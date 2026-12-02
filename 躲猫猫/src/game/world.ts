import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, maxSpeedOf, rand, randInt } from '../config';
import type { Room } from '../scene/room';
import { Player, SKILL_CAST, SKILL_CD, type PlayerInput, type SkillType } from './player';
import { YarnField, type YarnItem } from './yarnField';
import { Cat } from './cat';
import { deeplyWedged, rescueToFreeSpot } from '../shared/stuck';
import { sfx } from '../audio/sfx';
import { catVoice } from '../audio/catVoice';
import { screenShake } from '../ui/hud';

const ZERO = new THREE.Vector3();
const SKILLS: SkillType[] = ['tighten', 'wind', 'cut'];

export interface RoundResult {
  ranking: Player[];
  reason: 'time' | 'last';
}

/** 一局游戏：规则结算 + 猫 + 地面毛线 + 机器人 */
export class GameWorld {
  readonly players: Player[] = [];
  readonly cat: Cat;
  readonly yarns: YarnField;
  readonly human: Player;

  timeLeft = CONFIG.match.duration;
  over = false;
  onEnd?: (res: RoundResult) => void;

  private readonly toasts: { text: string; life: number }[] = [];
  private readonly wishBuf = new THREE.Vector3();
  private readonly botWander = new Map<Player, { x: number; z: number; t: number }>();
  private readonly windTargets = new Map<Player, { target: Player | null; yarn: YarnItem | null }>();
  private readonly windLines = new Map<Player, THREE.Line>();
  /** 下一次毛线雨倒计时 */
  private yarnRainT = CONFIG.events.yarnRainFirst;
  /** 玩家布下的绊线与丢出的诱饵（仅本局） */
  private readonly traps: { x: number; z: number; life: number; mesh: THREE.Mesh }[] = [];
  private readonly decoys: { x: number; z: number; life: number; mesh: THREE.Mesh }[] = [];

  constructor(
    private readonly physics: RAPIER.World,
    private readonly scene: THREE.Scene,
    private readonly room: Room,
    bots = 1,
    duration = CONFIG.match.duration,
  ) {
    this.timeLeft = duration;

    const colors = [0xd7263d, 0x2f7fd6, 0x35b06a, 0xb46ad9, 0xe0a52b, 0xe06b2b];
    const names = ['你', '蓝球', '绿球', '紫球', '金球', '橙球'];
    const spawns = room.spawnPoints;
    const total = Math.min(1 + bots, spawns.length);

    for (let i = 0; i < total; i++) {
      this.players.push(
        new Player(physics, scene, spawns[i], colors[i], names[i], i > 0),
      );
    }
    this.human = this.players[0];

    this.yarns = new YarnField(scene, room, this.players.length);
    this.cat = new Cat(physics, room, scene);

    this.cat.onCatch = (p) => {
      this.toast(p === this.human ? '被猫抓住了！' : `${p.name} 被猫抓住`);
      this.breakIncomingWind(p);
      this.clearWindLink(p);
      // 被抓住时刷新「断开」冷却，保证能立刻丢诱饵自救
      p.cds.cut = 0;
      p.lastCut = false;
      if (p === this.human) screenShake(1.2);
    };
    this.cat.onPlayTick = (p, catPos, t, yaw) => this.setSafeHeldPosition(p, catPos, t, yaw);
    this.cat.onPlayEnd = (p, catPos, wasExposed) => this.onCatPlayEnd(p, catPos, wasExposed);
    this.toast('提示：桌底、沙发底和书架缝，猫钻不进去');
  }

  get toastsView() {
    return this.toasts;
  }

  private toast(text: string) {
    if (this.toasts.length > 6) this.toasts.shift();
    this.toasts.push({ text, life: 2.4 });
  }

  // ---------------- 主循环 ----------------

  fixedUpdate(dt: number, input: PlayerInput) {
    if (this.over) {
      this.physics.step();
      return;
    }

    this.timeLeft -= dt;

    this.yarnRainT -= dt;
    if (this.yarnRainT <= 0) {
      this.yarnRainT = CONFIG.events.yarnRainInterval;
      this.yarns.spawn(
        Math.max(2, Math.round(CONFIG.events.yarnRainPerPlayer * this.players.length)),
      );
      this.toast('毛线雨来了！地上多出几团毛线');
      sfx.yarnRain();
    }

    for (const p of this.players) {
      if (!p.alive) continue;
      this.tickPlayer(p, p === this.human ? input : this.botInput(p, dt), dt);
    }

    const before = this.players.map((p) => (p.alive ? p.ball.speed : 0));
    this.physics.step();
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.alive) this.checkImpact(p, before[i]);
    }
    this.checkBumpSteal();

    this.fixStuck(dt);
    this.cat.update(dt, this.players);
    this.updateTeaseObjects(dt);
    this.yarns.update(dt);
    this.checkKnockable();

    for (const t of this.toasts) t.life -= dt;
    while (this.toasts.length > 0 && this.toasts[0].life <= 0) this.toasts.shift();

    if (this.timeLeft <= 0) {
      this.endMatch('time');
      return;
    }
    const alive = this.players.filter((p) => p.alive);
    if (this.players.length > 1 && alive.length <= 1) this.endMatch('last');
  }

  sync() {
    for (const p of this.players) {
      if (p.alive) p.ball.sync();
    }
    this.room.syncKnockables();
    this.syncWindEffects();
  }

  private tickPlayer(p: Player, input: PlayerInput, dt: number) {
    p.exposeCd = Math.max(0, p.exposeCd - dt);
    p.bumpCd = Math.max(0, p.bumpCd - dt);
    p.teaseCd = Math.max(0, p.teaseCd - dt);
    for (const k of SKILLS) p.cds[k] = Math.max(0, p.cds[k] - dt);

    const cutPressed = input.cut && !p.lastCut;
    const trapPressed = input.trap && !p.lastTrap;
    p.lastCut = input.cut;
    p.lastTrap = input.trap;
    // 「断开」：没有露出线头时不可用；露出线头（或被猫抓住）时，
    // 被缠绕则断开连线，否则丢线团诱饵
    if (
      (cutPressed || (p.held && input.cut)) &&
      p.alive &&
      !p.woundBy &&
      p.cds.cut <= 0 &&
      p.canUseCut
    ) {
      this.tryTease(p, 'decoy');
    }
    if (trapPressed && p.alive && p.teaseCd <= 0) {
      this.tryTease(p, 'trap');
    }

    if (p.held) return;
    if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);

    if (p.canAct) this.tickSkills(p, input, dt);

    if (p.canAct && p.casting?.type === 'wind') {
      // 释放缠绕时定在原地旋转，不能滚动
      p.ball.spinInPlace();
    } else {
      const scale = p.casting ? CONFIG.exposure.castingMoveScale : 1;
      this.wishBuf.copy(p.canAct ? input.wish : ZERO);
      p.ball.update(dt, this.wishBuf, scale);
    }
  }

  private tickSkills(p: Player, input: PlayerInput, dt: number) {
    const held: Record<SkillType, boolean> = {
      tighten: input.tighten,
      wind: input.wind,
      cut: input.cut,
    };
    const pressed: Record<SkillType, boolean> = {
      tighten: held.tighten && !p.lastHeld.tighten,
      wind: held.wind && !p.lastHeld.wind,
      cut: held.cut && !p.lastHeld.cut,
    };
    for (const k of SKILLS) p.lastHeld[k] = held[k];

    const c = p.casting;
    if (c) {
      // 技能点击后即持续读条，松开手指不会中断（移动端更稳定）
      if (!p.canAct) {
        if (c.type === 'wind') this.clearWindLink(p);
        p.casting = null;
        return;
      }
      c.t += dt;
      if (c.t >= SKILL_CAST[c.type]) {
        p.casting = null;
        p.cds[c.type] = SKILL_CD[c.type];
        this.resolveSkill(p, c.type);
      }
      return;
    }

    for (const k of SKILLS) {
      if (!held[k] || p.cds[k] > 0) continue;
      if (k === 'cut' && !p.woundBy) continue;
      if (k === 'wind') {
        const target = this.findWindTarget(p);
        const footY = p.ball.position.y - p.ball.radius;
        const yarn = this.yarns.findNear(p.ball.position, CONFIG.yarn.windRange, footY);
        if (!target && !yarn) {
          if (pressed.wind && p === this.human) this.toast('距离太远：靠近地上毛线或露线头的玩家');
          continue;
        }
        this.setWindLink(p, target, yarn);
      }
      p.casting = { type: k, t: 0 };
      break;
    }
  }

  private resolveSkill(p: Player, type: SkillType) {
    if (type === 'tighten') {
      p.setExposed(false);
      if (p.woundBy) {
        const attacker = p.woundBy;
        p.woundBy = null;
        attacker.casting = null;
        attacker.stun = 0.4;
        this.clearWindLink(attacker);
        sfx.tighten();
        this.toast(p === this.human ? '收紧了线头，挣脱缠绕' : `${p.name} 挣脱了缠绕`);
      }
      return;
    }

    if (type === 'cut') {
      const attacker = p.woundBy;
      if (!attacker) return;
      p.woundBy = null;
      attacker.casting = null;
      attacker.stun = CONFIG.skills.cut.attackerStun;
      this.clearWindLink(attacker);

      const lost = p.ball.takeOuterStrand(false);
      if (lost > 0) this.yarns.spawn(1, p.ball.position);
      sfx.cut();
      this.toast(p === this.human ? '断开了最外层毛线' : `${p.name} 断开了毛线`);
      if (p.ball.strands.length === 0) this.eliminate(p);
      return;
    }

    this.resolveWind(p);
  }

  private resolveWind(p: Player) {
    const link = this.windTargets.get(p);
    this.clearWindLink(p);
    const target = link
      ? link.target?.alive ? link.target : null
      : this.findWindTarget(p);

    if (target) {
      const ratio = p.diameter / target.diameter;
      const tol = CONFIG.match.tieTolerance;

      if (ratio > 1 + tol) {
        const lost = target.ball.takeOuterStrand();
        if (lost > 0) {
          p.ball.addStrand(lost);
          sfx.steal();
          this.toast(
            p === this.human
              ? `从 ${target.name} 身上缠走 ${lost.toFixed(1)} m`
              : `${p.name} 抢走了 ${target.name} 的毛线`,
          );
          if (target.ball.strands.length === 0) this.eliminate(target);
        }
      } else if (Math.abs(ratio - 1) <= tol) {
        this.pushApart(p, target);
        sfx.warn();
        this.toast(p === this.human ? '直径相同，反被弹开' : `${p.name} 缠不住对方`);
      } else {
        sfx.warn();
        this.toast(p === this.human ? '你比对方小，缠不动' : `${p.name} 缠不动`); 
      }
    } else {
      const yarn = link?.yarn && this.yarns.items.includes(link.yarn)
        ? link.yarn
        : this.yarns.findNear(p.ball.position, CONFIG.yarn.windRange, p.ball.position.y - p.ball.radius);
      if (yarn) {
        p.ball.addStrand(yarn.len);
        this.yarns.remove(yarn);
        sfx.pickup();
        this.toast(p === this.human ? `捡到 ${yarn.len.toFixed(1)} m 毛线` : `${p.name} 捡到毛线`);
      }
      if (!target && !yarn) sfx.windDone();
    }
  }

  private findWindTarget(p: Player): Player | null {
    let best: Player | null = null;
    let bestD = CONFIG.skills.wind.playerRange ** 2;
    for (const q of this.players) {
      if (q === p || !q.alive || !q.exposed) continue;
      const d = q.ball.position.distanceToSquared(p.ball.position);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    return best;
  }

  private setWindLink(p: Player, target: Player | null, yarn: YarnItem | null) {
    this.windTargets.set(p, { target, yarn });
    if (target) target.woundBy = p;
    const line = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.9 }),
    );
    line.frustumCulled = false;
    this.scene.add(line);
    this.windLines.set(p, line);
  }

  private clearWindLink(p: Player) {
    for (const q of this.players) {
      if (q.woundBy === p) q.woundBy = null;
    }
    this.windTargets.delete(p);
    const line = this.windLines.get(p);
    if (line) {
      this.scene.remove(line);
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
      this.windLines.delete(p);
    }
  }

  private syncWindEffects() {
    for (const [p, link] of this.windTargets) {
      // 缠绕读条已结束/被打断时，连线必须立刻断开，避免残留在场上
      if (!p.casting || p.casting.type !== 'wind') {
        this.clearWindLink(p);
        continue;
      }
      if ((link.target && !link.target.alive) || (link.yarn && !this.yarns.items.includes(link.yarn))) {
        p.casting = null;
        this.clearWindLink(p);
        continue;
      }
      const end = link.target?.ball.position ?? link.yarn?.pos;
      const line = this.windLines.get(p);
      if (end && line) line.geometry.setFromPoints([p.ball.position, end]);
    }
  }

  private pushApart(a: Player, b: Player) {
    const pa = a.ball.position;
    const pb = b.ball.position;
    let dx = pa.x - pb.x;
    let dz = pa.z - pb.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    a.ball.body.applyImpulse({ x: dx * 10, y: 3, z: dz * 10 }, true);
    b.ball.body.applyImpulse({ x: -dx * 10, y: 3, z: -dz * 10 }, true);
  }

  // ---------------- 状态变化 ----------------

  /** 变大后挤进家具/窄缝：持续一小段时间仍出不来就挪到最近空地 */
  private fixStuck(dt: number) {
    for (const p of this.players) {
      if (!p.alive || p.held) {
        p.stuckT = 0;
        continue;
      }
      const pos = p.ball.position;
      // 站在家具顶上属于正常位置，只处理贴地状态
      if (pos.y > p.ball.radius + 0.12) {
        p.stuckT = 0;
        continue;
      }
      const wedged =
        deeplyWedged(this.physics, p.ball.body, p.ball.radius) ||
        !this.room.ballFits(pos.x, pos.z, p.ball.radius) ||
        p.ball.radius * 2 > this.room.headroomAt(pos.x, pos.z) - 0.02;
      if (!wedged) {
        p.stuckT = 0;
        continue;
      }
      p.stuckT += dt;
      if (p.stuckT < 0.35) continue;
      if (rescueToFreeSpot(p.ball.body, p.ball.radius, this.room)) {
        p.stuckT = 0;
        if (p === this.human) this.toast('从夹缝里脱身了');
      }
    }
  }

  private exposePlayer(p: Player, reason: string) {
    if (p.exposed || !p.alive) return;
    p.setExposed(true);
    sfx.warn();
    this.toast(p === this.human ? `你露出线头了（${reason}）` : `${p.name} 露出线头`);
  }

  private checkImpact(p: Player, before: number) {
    if (p.exposeCd > 0) return;
    const after = p.ball.speed;

    if (before > CONFIG.exposure.impactSpeed && after < before * CONFIG.exposure.impactDrop) {
      p.exposeCd = CONFIG.exposure.rollCooldown;
      if (Math.random() < CONFIG.exposure.impactChance) this.exposePlayer(p, '撞得太狠');
      return;
    }
    if (after > maxSpeedOf(p.diameter) * CONFIG.exposure.overspeedRatio) {
      p.exposeCd = CONFIG.exposure.rollCooldown;
      if (Math.random() < CONFIG.exposure.overspeedChance) this.exposePlayer(p, '滚得太快');
    }
  }

  /** 大球高速撞小球：撞散对方最外层一根毛线，增加玩家之间的主动互动 */
  private checkBumpSteal() {
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.alive || a.held || a.bumpCd > 0) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.alive || b.held || b.bumpCd > 0) continue;

        const pa = a.ball.position;
        const pb = b.ball.position;
        if (Math.abs(pa.y - pb.y) > 0.45) continue;
        const reach = a.ball.radius + b.ball.radius + 0.04;
        const dist = Math.hypot(pa.x - pb.x, pa.z - pb.z);
        if (dist > reach || dist < 1e-3) continue;

        const big = a.diameter >= b.diameter ? a : b;
        const small = big === a ? b : a;
        if (big.diameter < small.diameter * CONFIG.match.bumpRatio) continue;

        const va = a.ball.body.linvel();
        const vb = b.ball.body.linvel();
        if (Math.hypot(va.x - vb.x, va.z - vb.z) < CONFIG.match.bumpSpeed) continue;

        const lost = small.ball.takeOuterStrand(false);
        if (lost <= 0) continue;

        a.bumpCd = CONFIG.match.bumpCooldown;
        b.bumpCd = CONFIG.match.bumpCooldown;
        this.yarns.spawn(1, small.ball.position);
        sfx.impact();
        if (big === this.human) {
          this.toast(`撞散了 ${small.name} 的 ${lost.toFixed(1)} m 毛线`);
        } else if (small === this.human) {
          this.toast(`被 ${big.name} 撞散了 ${lost.toFixed(1)} m 毛线`);
          screenShake(0.6);
        }
      }
    }
  }

  /** 甩线：丢线团诱饵把猫引开，或在原地布下绊线 */
  private tryTease(p: Player, mode: 'decoy' | 'trap') {
    if (!p.alive) return;
    const spent = p.ball.spendYarn(CONFIG.tease.cost);
    if (spent < CONFIG.tease.cost - 1e-3) {
      if (p === this.human) this.toast('至少留 2 根毛线才能甩线');
      return;
    }
    const pos = p.ball.position;

    if (mode === 'trap') {
      p.teaseCd = CONFIG.tease.cooldown;
      this.spawnTrap(pos.x, pos.z);
      if (p === this.human) this.toast('在原地布下绊线');
      sfx.windDone();
      return;
    }

    // 诱饵由「断开」触发，共用断开的冷却
    p.cds.cut = CONFIG.tease.cooldown;
    const catPos = this.cat.position;
    const dx = pos.x - catPos.x;
    const dz = pos.z - catPos.z;
    const l = Math.hypot(dx, dz) || 1;
    let tx = THREE.MathUtils.clamp(
      pos.x + (dx / l) * CONFIG.tease.decoyDist,
      0.7,
      CONFIG.world.width - 0.7,
    );
    let tz = THREE.MathUtils.clamp(
      pos.z + (dz / l) * CONFIG.tease.decoyDist,
      0.7,
      CONFIG.world.depth - 0.7,
    );
    if (!this.room.isFree(tx, tz, 0.25)) {
      tx = pos.x;
      tz = pos.z;
    }
    // 被猫抓住时丢诱饵可以，但猫正忙着玩你，不会被吸引
    if (!p.held) this.cat.lure(tx, tz);
    this.spawnDecoy(tx, tz);
    if (p === this.human) {
      this.toast(p.held ? '丢出线团，但猫正按着你，不为所动' : '丢出线团，猫被吸引住了！');
    }
    sfx.windDone();
  }

  private spawnDecoy(x: number, z: number) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xffd76a, roughness: 0.9 }),
    );
    mesh.position.set(x, 0.12, z);
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.decoys.push({ x, z, life: CONFIG.tease.decoyLife, mesh });
  }

  private spawnTrap(x: number, z: number) {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.018, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0xff5a6a, transparent: true, opacity: 0.8 }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.03, z);
    this.scene.add(mesh);
    this.traps.push({ x, z, life: CONFIG.tease.trapLife, mesh });
  }

  private updateTeaseObjects(dt: number) {
    const catPos = this.cat.position;
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const t = this.traps[i];
      t.life -= dt;
      t.mesh.scale.setScalar(1 + Math.sin(t.life * 6) * 0.12);
      let remove = t.life <= 0;
      if (!remove && this.cat.state !== 'PLAY') {
        if (Math.hypot(catPos.x - t.x, catPos.z - t.z) < CONFIG.tease.trapRadius) {
          this.cat.snare();
          sfx.warn();
          this.toast('猫被绊线缠住了！');
          remove = true;
        }
      }
      if (remove) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        this.traps.splice(i, 1);
      }
    }

    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.life -= dt;
      d.mesh.rotation.y += dt * 2;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        (d.mesh.material as THREE.Material).dispose();
        this.decoys.splice(i, 1);
      }
    }
  }

  /** 猫玩耍时始终把球放在猫所在的台面或地面上，避免被塞进墙里 */
  private setSafeHeldPosition(p: Player, catPos: THREE.Vector3, t: number, yaw: number) {
    const radius = p.ball.radius;
    // 以猫的正前方为基准，三段式：拍打弹跳 → 抛起 → 左右拨弄（不再整圈绕）
    const cycle = t % 2.5;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const sx = Math.cos(yaw);
    const sz = -Math.sin(yaw);
    let forward: number;
    let side: number;
    let lift: number;

    if (cycle < 0.8) {
      // 用爪子连续拍球，球在猫面前上下弹
      forward = 0.44;
      side = 0;
      lift = Math.abs(Math.sin(t * 12)) * 0.2;
    } else if (cycle < 1.65) {
      // 把球抛高再接
      const u = (cycle - 0.8) / 0.85;
      forward = 0.44 + u * 0.1;
      side = 0;
      lift = Math.sin(u * Math.PI) * 0.7;
    } else {
      // 按在地上左右拨动
      const u = cycle - 1.65;
      forward = 0.5;
      side = Math.sin(u * 7) * 0.42;
      lift = Math.abs(Math.sin(u * 9)) * 0.05;
    }

    const y = catPos.y + radius + 0.05 + lift;
    const margin = radius + 0.05;
    for (const scale of [1, 0.65, 0.3]) {
      for (const s of [side, -side]) {
        const x = THREE.MathUtils.clamp(
          catPos.x + fx * forward * scale + sx * s * scale,
          margin,
          CONFIG.world.width - margin,
        );
        const z = THREE.MathUtils.clamp(
          catPos.z + fz * forward * scale + sz * s * scale,
          margin,
          CONFIG.world.depth - margin,
        );
        if (Math.abs(this.room.groundHeightAt(x, z) - catPos.y) < 0.25) {
          p.ball.setHeldPosition(x, y, z);
          return;
        }
      }
    }
    const current = p.ball.position;
    p.ball.setHeldPosition(current.x, Math.max(current.y, catPos.y + radius + 0.04), current.z);
  }

  private onCatPlayEnd(p: Player, catPos: THREE.Vector3, wasExposed: boolean) {
    const drops: number[] = [];
    // 露出线头被抓：损失 1~3 根；未露出：损失 0~1 根
    const count = wasExposed
      ? randInt(CONFIG.cat.stealExposedMin, CONFIG.cat.stealExposedMax)
      : randInt(CONFIG.cat.stealNormalMin, CONFIG.cat.stealNormalMax);
    for (let i = 0; i < count; i++) {
      const v = p.ball.takeOuterStrand(true);
      if (v <= 0) break;
      drops.push(v);
    }

    const pp = p.ball.position;
    let dx = pp.x - catPos.x;
    let dz = pp.z - catPos.z;
    const l = Math.hypot(dx, dz) || 1;

    p.held = false;
    p.ball.endHold((dx / l) * 3.4, (dz / l) * 3.4);
    sfx.release();

    for (let i = 0; i < drops.length; i++) this.yarns.spawn(1, pp);

    this.toast(
      drops.length > 0
        ? p === this.human
          ? `被猫抢走 ${drops.length} 根毛线`
          : `${p.name} 被猫抢走 ${drops.length} 根毛线`
        : p === this.human
          ? '被猫戏弄了一番'
          : `${p.name} 被猫戏弄了一番`,
    );
    if (p === this.human) this.toast('猫对你失去兴趣，转身离开了');
    if (p.ball.strands.length === 0) this.eliminate(p);
  }

  private eliminate(p: Player) {
    if (p.eliminated) return;
    this.breakIncomingWind(p);
    this.clearWindLink(p);
    p.eliminate();
    this.toast(p === this.human ? '毛线被抢空，出局' : `${p.name} 出局`);
  }

  /** 打断“正在缠绕 p”的那名玩家，避免连线残留 */
  private breakIncomingWind(p: Player) {
    const attacker = p.woundBy;
    if (!attacker) return;
    attacker.casting = null;
    this.clearWindLink(attacker);
  }

  private checkKnockable() {
    for (const p of this.players) {
      if (!p.alive || p.ball.speed < CONFIG.match.impactKnockSpeed) continue;
      const bp = p.ball.position;
      for (const k of this.room.knockables) {
        if (!k.armed) continue;
        const dx = bp.x - k.pos.x;
        const dz = bp.z - k.pos.z;
        if (Math.hypot(dx, dz) < p.ball.radius + 0.5) {
          this.room.knockDown(bp.clone().sub(k.pos).setY(0).normalize());
          sfx.impact();
          this.toast('拖把被撞倒了');
        }
      }
    }
  }

  private endMatch(reason: 'time' | 'last') {
    if (this.over) return;
    this.over = true;
    catVoice.purrStop();
    const ranking = [...this.players].sort((a, b) => {
      if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
      return b.diameter - a.diameter;
    });
    if (ranking[0] === this.human) sfx.win();
    else sfx.lose();
    this.onEnd?.({ ranking, reason });
  }

  // ---------------- 机器人 ----------------

  private botInput(p: Player, dt: number): PlayerInput {
    const out: PlayerInput = {
      wish: new THREE.Vector3(),
      tighten: false,
      wind: false,
      cut: false,
      trap: false,
    };
    if (!p.alive || p.held || p.stun > 0) return out;

    if (p.woundBy) {
      if (p.ball.strands.length > 2) out.cut = true;
      else out.tighten = true;
      return out;
    }

    const pos = p.ball.position;
    const catPos = this.cat.position;
    const catD = Math.hypot(catPos.x - pos.x, catPos.z - pos.z);

    if (p.exposed && catD < 7) {
      out.tighten = true;
      return out;
    }

    if (catD < 4.2) {
      out.wish.set(pos.x - catPos.x, 0, pos.z - catPos.z).normalize();
      return out;
    }

    const victim = this.findBotVictim(p);
    if (victim) {
      const vp = victim.ball.position;
      const d = Math.hypot(vp.x - pos.x, vp.z - pos.z);
      if (d > 1.2) out.wish.set(vp.x - pos.x, 0, vp.z - pos.z).normalize();
      else out.wind = true;
      return out;
    }

    const yarn = this.yarns.findNear(pos, 12, pos.y - p.ball.radius);
    if (yarn) {
      const d = Math.hypot(yarn.pos.x - pos.x, yarn.pos.z - pos.z);
      if (d > 0.75) out.wish.set(yarn.pos.x - pos.x, 0, yarn.pos.z - pos.z).normalize();
      else out.wind = true;
      return out;
    }

    let w = this.botWander.get(p);
    if (!w || w.t <= 0 || Math.hypot(w.x - pos.x, w.z - pos.z) < 0.6) {
      w = { x: rand(1, CONFIG.world.width - 1), z: rand(1, CONFIG.world.depth - 1), t: 4 };
      this.botWander.set(p, w);
    }
    w.t -= dt;
    out.wish.set(w.x - pos.x, 0, w.z - pos.z).normalize();
    return out;
  }

  private findBotVictim(p: Player): Player | null {
    let best: Player | null = null;
    let bestD = 36;
    for (const q of this.players) {
      if (q === p || !q.alive || !q.exposed) continue;
      if (p.diameter < q.diameter * 1.1) continue;
      const d = q.ball.position.distanceToSquared(p.ball.position);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    return best;
  }
}
