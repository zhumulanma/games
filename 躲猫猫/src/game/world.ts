import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, maxSpeedOf, rand, randInt } from '../config';
import type { Room } from '../scene/room';
import { Player, SKILL_CAST, SKILL_CD, type PlayerInput, type SkillType } from './player';
import { YarnField, type YarnItem } from './yarnField';
import { Cat } from './cat';
import { deeplyWedged, rescueToFreeSpot } from '../shared/stuck';
import { ANCHORS, anchorName, getAnchor, type AnchorDef } from '../shared/anchors';
import { applyAnchorConstraint, applyEntangleConstraint, hasLineOfSight } from '../shared/tether';
import { TargetHighlight } from '../player/targetHighlight';
import { sfx } from '../audio/sfx';
import { catVoice } from '../audio/catVoice';
import { screenShake } from '../ui/hud';

const ZERO = new THREE.Vector3();
const SKILLS: SkillType[] = ['tighten', 'relax', 'wind', 'cut'];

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
  private readonly windTargets = new Map<
    Player,
    { target: Player | null; yarn: YarnItem | null; anchor: AnchorDef | null }
  >();
  private readonly windLines = new Map<Player, THREE.Line>();
  private readonly anchorLines = new Map<Player, THREE.Line>();
  private readonly entangleLines = new Map<string, THREE.Line>();
  private readonly highlight: TargetHighlight;
  private windHintLabel: string | null = null;
  /** 下一次毛线雨倒计时 */
  private yarnRainT = CONFIG.events.yarnRainFirst;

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
    this.highlight = new TargetHighlight(scene);

    this.cat.onCatch = (p) => {
      this.toast(p === this.human ? '被猫抓住了！' : `${p.name} 被猫抓住`);
      this.breakAllLinks(p);
      this.clearWindLink(p);
      this.cancelIncomingWind(p);
      if (p === this.human) screenShake(1.2);
    };
    this.cat.onPlayTick = (p, catPos, t, yaw) => this.setSafeHeldPosition(p, catPos, t, yaw);
    this.cat.onPlayEnd = (p, catPos, wasExposed) => this.onCatPlayEnd(p, catPos, wasExposed);
    this.toast('提示：桌底、沙发底和书架缝，猫钻不进去');
  }

  get toastsView() {
    return this.toasts;
  }

  /** 当前可缠绕目标提示文案，无可选目标时为 null */
  get windHintText(): string | null {
    return this.windHintLabel;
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
    this.applyLinkConstraints();

    this.fixStuck(dt);
    this.cat.update(dt, this.players);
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

  sync(dt = 1 / 60) {
    for (const p of this.players) {
      if (p.alive) p.ball.sync();
    }
    this.room.syncKnockables();
    this.syncWindEffects();
    this.syncLinkVisuals();
    this.updateWindHint(dt);
  }

  /** 高亮当前最优先可缠绕目标（与技能实际选目标共用同一规则） */
  private updateWindHint(dt: number) {
    this.highlight.update(dt);
    const p = this.human;
    let pos: THREE.Vector3 | null = null;
    let size = 0.6;
    let color = 0xffd166;
    let label: string | null = null;

    if (p.alive && p.canAct && !p.casting && p.anchorId === null && p.cds.wind <= 0) {
      const info = this.findWindTarget(p);
      if (info.target) {
        pos = info.target.ball.position.clone();
        size = Math.max(0.85, info.target.diameter + 0.55);
        color = 0xff9f80;
        const state = p.entangledWith === info.target ? '缠绕中' : '露出线头';
        label = `可缠绕：${info.target.name}（${state}）`;
      } else if (info.yarn) {
        pos = info.yarn.pos.clone().setY(info.yarn.pos.y + 0.06);
        size = 0.65;
        color = 0x8fe3ff;
        label = `可缠绕：毛线 ${info.yarn.len.toFixed(1)} m`;
      } else if (info.anchor) {
        pos = new THREE.Vector3(info.anchor.x, info.anchor.y, info.anchor.z);
        size = 0.55;
        color = 0xffd166;
        label = `可缠绕：${anchorName(info.anchor)}（末根 ${p.ball.lastStrandLen.toFixed(1)} m）`;
      }
    }

    if (pos && label) {
      this.highlight.show(pos.x, pos.y, pos.z, size, color);
      this.windHintLabel = label;
    } else {
      this.highlight.hide();
      this.windHintLabel = null;
    }
  }

  private tickPlayer(p: Player, input: PlayerInput, dt: number) {
    p.exposeCd = Math.max(0, p.exposeCd - dt);
    p.bumpCd = Math.max(0, p.bumpCd - dt);
    for (const k of SKILLS) p.cds[k] = Math.max(0, p.cds[k] - dt);

    if (p.held) return;
    if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);

    // 挂点状态下按住「缩紧」/「放松」：持续收线或放线，不进入普通读条
    if (p.alive && p.anchorId !== null && p.canAct) {
      if (input.tighten) this.reelAnchor(p, dt);
      else if (input.relax) this.relaxAnchor(p, dt);
    }

    if (p.canAct) {
      this.tickSkills(p, input, dt);
    } else if (p.casting) {
      if (p.casting.type === 'wind') this.clearWindLink(p);
      p.casting = null;
    }

    if (!p.alive) return;
    if (p.canAct && p.casting?.type === 'wind') {
      // 释放缠绕时定在原地旋转，不能滚动
      p.ball.spinInPlace();
    } else {
      const castingScale = p.casting ? CONFIG.exposure.castingMoveScale : 1;
      const entangledScale = p.entangledWith ? CONFIG.entangle.moveScale : 1;
      const scale = Math.min(castingScale, entangledScale);
      this.wishBuf.copy(p.canAct ? input.wish : ZERO);
      p.ball.update(
        dt,
        this.wishBuf,
        scale,
        p.anchorId !== null ? CONFIG.anchor.swingAirControl : undefined,
      );
    }
  }

  /** 挂点收线：缩短绳长，由物理约束把玩家拉向挂点 */
  private reelAnchor(p: Player, dt: number) {
    const anchor = p.anchorId !== null ? getAnchor(p.anchorId) : undefined;
    if (!anchor) {
      this.breakAnchor(p);
      return;
    }
    const minRope = p.ball.radius + CONFIG.anchor.minRopeMargin;
    if (p.anchorRope > minRope) {
      p.anchorRope = Math.max(minRope, p.anchorRope - CONFIG.anchor.ropeSpeed * dt);
    }
  }

  /** 挂点放线：放长绳长，像松开卷线一样慢慢拉开与挂点的距离（不超过末根毛线长度） */
  private relaxAnchor(p: Player, dt: number) {
    const anchor = p.anchorId !== null ? getAnchor(p.anchorId) : undefined;
    if (!anchor) {
      this.breakAnchor(p);
      return;
    }
    const maxRope = p.ball.lastStrandLen;
    if (p.anchorRope < maxRope) {
      p.anchorRope = Math.min(maxRope, p.anchorRope + CONFIG.anchor.ropeSpeed * dt);
    }
  }

  private tickSkills(p: Player, input: PlayerInput, dt: number) {
    const held: Record<SkillType, boolean> = {
      tighten: input.tighten,
      relax: input.relax,
      wind: input.wind,
      cut: input.cut,
    };
    const pressed: Record<SkillType, boolean> = {
      tighten: held.tighten && !p.lastHeld.tighten,
      relax: false,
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
      if (k === 'relax') continue; // 放松仅在挂点状态下按住生效，不读条
      if (!held[k] || p.cds[k] > 0) continue;
      if (k === 'cut' && !p.canUseCut) continue;
      // 挂点状态下只能用滚动、缩紧收线、放松放线、断开
      if (p.anchorId !== null && k !== 'cut') continue;
      if (k === 'wind') {
        const info = this.findWindTarget(p);
        if (!info.target && !info.yarn && !info.anchor) {
          if (pressed.wind && p === this.human) {
            this.toast('距离太远：靠近毛线、露线头的玩家或挂点');
          }
          continue;
        }
        this.setWindLink(p, info);
      }
      p.casting = { type: k, t: 0 };
      break;
    }
  }

  private resolveSkill(p: Player, type: SkillType) {
    if (type === 'relax') return; // 放松是按住放线，不在这里结算
    if (type === 'tighten') {
      // 挂点状态下的缩紧是按住收线，不在这里结算
      if (p.anchorId !== null) return;
      const wasExposed = p.exposed;
      p.setExposed(false);
      if (wasExposed) {
        sfx.tighten();
        this.toast(p === this.human ? '收紧了线头' : `${p.name} 收紧了线头`);
      }
      return;
    }

    if (type === 'cut') {
      this.resolveCut(p);
      return;
    }

    this.resolveWind(p);
  }

  private resolveCut(p: Player) {
    if (!p.alive) return;
    const linked = p.entangledWith !== null || p.anchorId !== null;
    this.breakEntangle(p);
    this.breakAnchor(p);
    p.setExposed(false);

    const lost = p.ball.takeOuterStrand(true);
    if (lost > 0) {
      // 缠绕玩家 / 挂点中断开：毛线直接消失；其他情况掉落等长毛线团
      if (!linked) this.yarns.spawnExact(lost, p.ball.position);
      sfx.cut();
      this.toast(
        p === this.human
          ? `断开了 ${lost.toFixed(1)} m 毛线`
          : `${p.name} 断开了毛线`,
      );
    }
    if (p.ball.strands.length === 0) this.eliminate(p);
  }

  private resolveWind(p: Player) {
    const locked = this.windTargets.get(p);
    this.clearWindLink(p);
    let target: Player | null = null;
    let yarn: YarnItem | null = null;
    let anchor: AnchorDef | null = null;

    if (locked) {
      if (locked.target?.alive) target = locked.target;
      if (locked.yarn && this.yarns.items.includes(locked.yarn)) yarn = locked.yarn;
      if (locked.anchor && this.canAttachAnchor(p, locked.anchor)) anchor = locked.anchor;
    } else {
      const info = this.findWindTarget(p);
      target = info.target;
      yarn = info.yarn;
      anchor = info.anchor;
    }

    if (target) {
      this.resolvePlayerWind(p, target);
      return;
    }
    if (yarn) {
      p.ball.addStrand(yarn.len);
      this.yarns.remove(yarn);
      sfx.pickup();
      this.toast(p === this.human ? `捡到 ${yarn.len.toFixed(1)} m 毛线` : `${p.name} 捡到毛线`);
      return;
    }
    if (anchor) {
      this.resolveAnchorWind(p, anchor);
      return;
    }
    sfx.windDone();
  }

  private resolvePlayerWind(p: Player, target: Player) {
    if (target === p || !target.alive || target.held) return;
    if (p.entangledWith && p.entangledWith !== target) return;
    if (target.entangledWith && target.entangledWith !== p) {
      if (p === this.human) this.toast(`${target.name} 已被其他人缠绕`);
      return;
    }
    // 目标若在挂点上，末根毛线被抢/缠绕时挂点强制断开
    if (target.anchorId !== null) this.breakAnchor(target);

    if (p.entangledWith !== target) {
      p.entangledWith = target;
      target.entangledWith = p;
      if (p === this.human) this.toast(`缠住了 ${target.name}`);
      else if (target === this.human) this.toast(`被 ${p.name} 缠住了`);
    }

    if (p.diameter + 1e-6 >= target.diameter + CONFIG.skills.wind.stealGap) {
      const lost = target.ball.takeOuterStrand(true);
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
    } else {
      sfx.warn();
      this.toast(
        p === this.human
          ? `直径不足（需比对方大 ${CONFIG.skills.wind.stealGap.toFixed(1)} m），缠不动`
          : `${p.name} 缠不动 ${target.name}`,
      );
    }
  }

  private resolveAnchorWind(p: Player, anchor: AnchorDef) {
    if (p.anchorId !== null || p.entangledWith !== null) {
      sfx.warn();
      return;
    }
    if (!this.canAttachAnchor(p, anchor)) {
      if (p === this.human) this.toast('距离太远或被遮挡，缠不到挂点');
      return;
    }
    p.anchorId = anchor.id;
    // 初始绳长取当前距离（拉直状态）：按住「放松」可慢慢放线拉开，「缩紧」收线拉近
    const dist = Math.hypot(
      anchor.x - p.ball.position.x,
      anchor.y - p.ball.position.y,
      anchor.z - p.ball.position.z,
    );
    const minRope = p.ball.radius + CONFIG.anchor.minRopeMargin;
    p.anchorRope = Math.min(p.ball.lastStrandLen, Math.max(minRope, dist));
    sfx.windDone();
    this.toast(p === this.human ? '缠住了挂点，按住缩紧/放松收放线' : `${p.name} 缠住了挂点`);
  }

  private canAttachAnchor(p: Player, anchor: AnchorDef): boolean {
    const maxDist = p.ball.lastStrandLen;
    if (maxDist <= 0) return false;
    const pos = p.ball.position;
    const dist = Math.hypot(anchor.x - pos.x, anchor.y - pos.y, anchor.z - pos.z);
    if (dist > maxDist + 1e-4) return false;
    return hasLineOfSight(this.physics, pos, anchor, p.ball.body, CONFIG.anchor.rayMargin);
  }

  private findWindTarget(p: Player): {
    target: Player | null;
    yarn: YarnItem | null;
    anchor: AnchorDef | null;
  } {
    const pos = p.ball.position;
    const EPS = 1e-4;
    let target: Player | null = null;
    let yarn: YarnItem | null = null;
    let anchor: AnchorDef | null = null;
    let bestD = Infinity;

    // 1. 玩家（同距离时优先级最高）
    if (p.entangledWith && p.entangledWith.alive) {
      const q = p.entangledWith;
      const qp = q.ball.position;
      target = q;
      bestD = Math.hypot(qp.x - pos.x, qp.y - pos.y, qp.z - pos.z);
    } else {
      const maxRange = CONFIG.skills.wind.playerRange;
      for (const q of this.players) {
        if (q === p || !q.alive || q.held || !q.exposed) continue;
        if (q.entangledWith && q.entangledWith !== p) continue;
        const qp = q.ball.position;
        const d = Math.hypot(qp.x - pos.x, qp.y - pos.y, qp.z - pos.z);
        if (d <= maxRange + EPS && d < bestD) {
          bestD = d;
          target = q;
        }
      }
    }

    // 2. 散落毛线：必须比玩家更近才替换
    const footY = pos.y - p.ball.radius;
    const nearYarn = this.yarns.findNear(pos, CONFIG.yarn.windRange, footY);
    if (nearYarn) {
      const yp = nearYarn.pos;
      const d = Math.hypot(yp.x - pos.x, yp.y - pos.y, yp.z - pos.z);
      if (d < bestD - EPS) {
        yarn = nearYarn;
        target = null;
        bestD = d;
      }
    }

    // 3. 挂点：必须比玩家/毛线更近才替换
    if (p.anchorId === null && p.entangledWith === null) {
      const maxDist = p.ball.lastStrandLen;
      if (maxDist > 0) {
        let bestA: AnchorDef | null = null;
        let bestAD = maxDist + EPS;
        for (const a of ANCHORS) {
          const d = Math.hypot(a.x - pos.x, a.y - pos.y, a.z - pos.z);
          if (d >= bestAD) continue;
          if (!hasLineOfSight(this.physics, pos, a, p.ball.body, CONFIG.anchor.rayMargin)) continue;
          bestAD = d;
          bestA = a;
        }
        if (bestA && bestAD < bestD - EPS) {
          anchor = bestA;
          target = null;
          yarn = null;
          bestD = bestAD;
        }
      }
    }

    return { target, yarn, anchor };
  }

  private setWindLink(
    p: Player,
    info: { target: Player | null; yarn: YarnItem | null; anchor: AnchorDef | null },
  ) {
    this.clearWindLink(p);
    this.windTargets.set(p, info);
    const line = this.makeLinkLine(0xffd76a);
    this.windLines.set(p, line);
  }

  private clearWindLink(p: Player) {
    this.windTargets.delete(p);
    const line = this.windLines.get(p);
    if (line) {
      this.disposeLine(line);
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
      let end: THREE.Vector3 | null = null;
      if (link.target) {
        if (!link.target.alive || link.target.held) {
          p.casting = null;
          this.clearWindLink(p);
          continue;
        }
        end = link.target.ball.position;
      } else if (link.yarn) {
        if (!this.yarns.items.includes(link.yarn)) {
          p.casting = null;
          this.clearWindLink(p);
          continue;
        }
        end = link.yarn.pos;
      } else if (link.anchor) {
        if (!this.canAttachAnchor(p, link.anchor)) {
          p.casting = null;
          this.clearWindLink(p);
          continue;
        }
        end = new THREE.Vector3(link.anchor.x, link.anchor.y, link.anchor.z);
      }
      const line = this.windLines.get(p);
      if (end && line) line.geometry.setFromPoints([p.ball.position, end]);
    }
  }

  private makeLinkLine(color: number): THREE.Line {
    const line = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }),
    );
    line.frustumCulled = false;
    this.scene.add(line);
    return line;
  }

  private disposeLine(line: THREE.Line) {
    this.scene.remove(line);
    line.geometry.dispose();
    (line.material as THREE.Material).dispose();
  }

  private syncLinkVisuals() {
    // 挂点连线
    for (const [p, line] of this.anchorLines) {
      if (!p.alive || p.anchorId === null || !getAnchor(p.anchorId)) {
        this.disposeLine(line);
        this.anchorLines.delete(p);
      }
    }
    for (const p of this.players) {
      if (!p.alive || p.anchorId === null) continue;
      const a = getAnchor(p.anchorId);
      if (!a) continue;
      let line = this.anchorLines.get(p);
      if (!line) {
        line = this.makeLinkLine(p.color);
        this.anchorLines.set(p, line);
      }
      line.geometry.setFromPoints([p.ball.position, new THREE.Vector3(a.x, a.y, a.z)]);
    }

    // 玩家之间的缠绕连线
    const active = new Set<string>();
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const q = p.entangledWith;
      if (!p.alive || !q || !q.alive) continue;
      const j = this.players.indexOf(q);
      if (j < 0 || i > j) continue;
      const key = `${i}-${j}`;
      active.add(key);
      let line = this.entangleLines.get(key);
      if (!line) {
        line = this.makeLinkLine(0xffd76a);
        this.entangleLines.set(key, line);
      }
      line.geometry.setFromPoints([p.ball.position, q.ball.position]);
    }
    for (const [key, line] of this.entangleLines) {
      if (active.has(key)) continue;
      this.disposeLine(line);
      this.entangleLines.delete(key);
    }
  }

  private applyLinkConstraints() {
    for (const p of this.players) {
      if (!p.alive || p.held) continue;
      if (p.anchorId !== null) {
        const a = getAnchor(p.anchorId);
        if (!a) {
          this.breakAnchor(p);
        } else {
          applyAnchorConstraint(p.ball.body, a, p.anchorRope);
        }
      }
    }

    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const q = p.entangledWith;
      if (!p.alive || !q) {
        if (p.entangledWith) this.breakEntangle(p);
        continue;
      }
      if (!q.alive || q.entangledWith !== p) {
        this.breakEntangle(p);
        continue;
      }
      const j = this.players.indexOf(q);
      if (j < 0 || i > j) continue;
      if (p.held || q.held) {
        this.breakEntangle(p);
        continue;
      }
      applyEntangleConstraint(
        p.ball.body,
        p.ball.radius,
        q.ball.body,
        q.ball.radius,
        CONFIG.entangle.maxGap,
      );
    }
  }

  private breakEntangle(p: Player) {
    const q = p.entangledWith;
    p.entangledWith = null;
    if (!q) return;
    if (q.entangledWith === p) q.entangledWith = null;
    const qLink = this.windTargets.get(q);
    if (q.casting?.type === 'wind' && qLink?.target === p) {
      q.casting = null;
      this.clearWindLink(q);
    }
  }

  private breakAnchor(p: Player) {
    p.anchorId = null;
    p.anchorRope = 0;
  }

  private breakAllLinks(p: Player) {
    this.breakEntangle(p);
    this.breakAnchor(p);
  }

  /** 取消其他玩家对 p 正在进行的缠绕读条 */
  private cancelIncomingWind(p: Player) {
    for (const q of this.players) {
      if (q.casting?.type === 'wind' && this.windTargets.get(q)?.target === p) {
        q.casting = null;
        this.clearWindLink(q);
      }
    }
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
        if (small.anchorId !== null) this.breakAnchor(small);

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
    this.breakAllLinks(p);
    this.clearWindLink(p);
    this.cancelIncomingWind(p);
    p.eliminate();
    this.toast(p === this.human ? '毛线被抢空，出局' : `${p.name} 出局`);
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
      relax: false,
      wind: false,
      cut: false,
    };
    if (!p.alive || p.held || p.stun > 0) return out;

    if (p.entangledWith) {
      if (p.ball.strands.length >= 2) out.cut = true;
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
      if (q.entangledWith && q.entangledWith !== p) continue;
      if (p.diameter + 1e-6 < q.diameter + CONFIG.skills.wind.stealGap) continue;
      const d = q.ball.position.distanceToSquared(p.ball.position);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    return best;
  }
}
