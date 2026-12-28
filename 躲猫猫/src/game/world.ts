import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { clamp, randInt } from '../config';
import { SOLO, soloMaxSpeedOf } from '../config.solo';
import type { Room } from '../scene/room';
import { Player, SKILL_CAST, SKILL_CD, type PlayerInput, type SkillType } from './player';
import { YarnField, type YarnItem } from './yarnField';
import { PushItems } from './pushItems';
import { Cat, type CatState, type NoiseInfo } from './cat';
import { deeplyWedged, rescueToFreeSpot } from '../shared/stuck';
import { ANCHORS, anchorName, getAnchor, type AnchorDef } from '../shared/anchors';
import { applyAnchorConstraint, hasLineOfSight } from '../shared/tether';
import { TargetHighlight } from '../player/targetHighlight';
import { sfx } from '../audio/sfx';
import { catVoice } from '../audio/catVoice';
import { screenShake } from '../ui/hud';

const ZERO = new THREE.Vector3();
const SKILLS: SkillType[] = ['tighten', 'relax', 'wind', 'cut'];

export interface RoundResult {
  won: boolean;
  reason: 'win' | 'yarn';
  time: number;
  yarnCollected: number;
  timesCaught: number;
  catsStunned: number;
  totalCats: number;
}

export interface CatView {
  state: CatState;
  label: string;
  stunLeft: number;
  fatigue: number;
  /** 调试探针用坐标 */
  x: number;
  z: number;
}

interface WindLink {
  yarn: YarnItem | null;
  anchor: AnchorDef | null;
}

/** 单机一局：保留全部技能与挂点，猫改为多只并拥有疲劳、睡眠、调查与眩晕状态 */
export class GameWorld {
  readonly human: Player;
  readonly cats: Cat[] = [];
  readonly yarns: YarnField;
  readonly pushItems: PushItems;

  timeElapsed = 0;
  over = false;
  onEnd?: (res: RoundResult) => void;

  /** 当前滚动噪音半径与 0~1 强度，供 HUD 展示 */
  noiseRadius = 0;
  noiseRatio = 0;
  /** 当前动态音乐紧张度 */
  musicTension = 0.2;

  private readonly noise: NoiseInfo = { x: 0, z: 0, radius: 0 };
  private readonly toasts: { text: string; life: number }[] = [];
  private readonly wishBuf = new THREE.Vector3();

  private windTarget: WindLink | null = null;
  private windLine: THREE.Line | null = null;
  private anchorLine: THREE.Line | null = null;
  private windHintLabel: string | null = null;
  private readonly highlight: TargetHighlight;

  private yarnRainT = SOLO.events.yarnRainFirst;
  private yarnCollected = 0;
  private timesCaught = 0;
  private bumpNoticeCd = 0;

  constructor(
    private readonly physics: RAPIER.World,
    private readonly scene: THREE.Scene,
    private readonly room: Room,
    catCount?: number,
  ) {
    const count = catCount === 2 || catCount === 3 ? catCount : Math.random() < 0.5 ? 2 : 3;
    const spawns = room.spawnPoints;
    this.human = new Player(physics, scene, spawns[0], 0xd7263d, '你');
    this.yarns = new YarnField(scene, room);
    this.pushItems = new PushItems(physics, scene, room);
    this.highlight = new TargetHighlight(scene);

    for (let i = 0; i < count; i++) {
      const restSpot = room.catRestSpots[i % room.catRestSpots.length].clone();
      this.cats.push(new Cat(physics, room, scene, { restSpot, spawn: restSpot }));
    }

    for (const cat of this.cats) {
      cat.onCatch = (p) => this.onCatCatch(p);
      cat.onPlayTick = (p, catPos, t, yaw) => this.setSafeHeldPosition(p, catPos, t, yaw);
      cat.onPlayEnd = (p, catPos, wasExposed) => this.onCatPlayEnd(p, catPos, wasExposed);
    }

    this.toast(`房间里有 ${count} 只猫：滚得越快越吵，别让它们抢光你的毛线`);
  }

  get toastsView() {
    return this.toasts;
  }

  /** 当前可缠绕目标提示文案，无可选目标时为 null */
  get windHintText(): string | null {
    return this.windHintLabel;
  }

  /** 被猫抓住的总次数（调试探针用） */
  get caughtCount(): number {
    return this.timesCaught;
  }

  get pushPropsView() {
    return this.pushItems.view();
  }

  get catsView(): CatView[] {
    return this.cats.map((cat) => ({
      state: cat.state,
      label: catStateLabel(cat.state),
      stunLeft: cat.stunLeft,
      fatigue: cat.fatigueRatio,
      x: Number(cat.position.x.toFixed(2)),
      z: Number(cat.position.z.toFixed(2)),
    }));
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

    const p = this.human;
    this.timeElapsed += dt;
    this.bumpNoticeCd = Math.max(0, this.bumpNoticeCd - dt);

    this.yarnRainT -= dt;
    if (this.yarnRainT <= 0) {
      this.yarnRainT = SOLO.events.yarnRainInterval;
      this.yarns.spawn(SOLO.events.yarnRainCount);
      this.toast('毛线雨来了！地上多出几团毛线');
      sfx.yarnRain();
    }

    if (p.alive) this.tickPlayer(p, input, dt);

    // 物理步进前记录滚动速度：撞到猫/墙后求解器会立刻改变速度，撞晕与噪音要用接近瞬间的速度
    const before = p.alive ? p.ball.speed : 0;
    const groundedBefore = p.alive && p.ball.grounded;
    this.physics.step();
    if (p.alive) this.checkImpact(p, before);
    this.applyAnchorLink(p);
    this.fixStuck(dt);

    const noise = this.updateNoise(before, groundedBefore);
    const bigBall = p.alive && p.diameter >= SOLO.cat.stun.diameter;
    const canStunRoll =
      p.alive &&
      !p.held &&
      groundedBefore &&
      p.anchorId === null &&
      bigBall &&
      before >= SOLO.cat.stun.minSpeed;
    for (const cat of this.cats) cat.update(dt, p, noise, canStunRoll, bigBall);
    for (const cat of this.cats) cat.separateFrom(this.cats);

    if (p.alive) this.handleCatContact(p, before, groundedBefore);

    // 高处小物件：从高处坠落砸中猫时，效果与毛线球撞晕一致
    this.pushItems.update(dt, this.cats, p.alive ? [p] : [], (wasSleeping) => {
      sfx.impact();
      screenShake(1.3);
      const allDown = this.cats.every((c) => c.isStunned);
      this.toast(
        allDown
          ? '小物件砸晕了最后一只猫！'
          : wasSleeping
            ? '睡梦中小物件砸晕了一只猫！'
            : '高处掉下的小物件砸晕了一只猫！',
      );
    });

    this.yarns.update(dt);
    if (p.alive) this.checkKnockable(p);

    for (const t of this.toasts) t.life -= dt;
    while (this.toasts.length > 0 && this.toasts[0].life <= 0) this.toasts.shift();

    this.updateTension();

    if (p.alive && (p.ball.strands.length === 0 || p.yarn <= 1e-4)) {
      this.endMatch(false, 'yarn');
      return;
    }
    if (this.cats.length > 0 && this.cats.every((c) => c.isStunned)) {
      this.endMatch(true, 'win');
    }
  }

  sync(dt = 1 / 60) {
    const p = this.human;
    if (p.alive) p.ball.sync();
    this.room.syncKnockables();
    this.pushItems.sync();
    this.syncWindEffects();
    this.syncAnchorLine();
    this.updateWindHint(dt);
  }

  private updateNoise(rollSpeed: number, grounded: boolean): NoiseInfo {
    const p = this.human;
    this.noise.x = 0;
    this.noise.z = 0;
    this.noise.radius = 0;
    if (p.alive && !p.held && !p.ball.isHeld && grounded) {
      const bp = p.ball.position;
      this.noise.x = bp.x;
      this.noise.z = bp.z;
      const n = SOLO.cat.noise;
      const t = clamp((rollSpeed - n.quietSpeed) / (n.maxSpeed - n.quietSpeed), 0, 1);
      this.noise.radius = n.maxRadius * t;
    }
    this.noiseRadius = this.noise.radius;
    this.noiseRatio = clamp(this.noise.radius / SOLO.cat.noise.maxRadius, 0, 1);
    return this.noise;
  }

  private updateTension() {
    if (this.over) {
      this.musicTension = 0.15;
      return;
    }
    const hp = this.human.ball.position;
    let minDist = Infinity;
    let chasing = false;
    let investigating = false;
    let active = 0;
    for (const cat of this.cats) {
      if (cat.isStunned) continue;
      active++;
      const cp = cat.position;
      const d = Math.hypot(cp.x - hp.x, cp.z - hp.z) + (cat.isSleeping ? 4 : 0);
      if (d < minDist) minDist = d;
      if (cat.state === 'CHASE' || cat.state === 'POUNCE') chasing = true;
      if (cat.state === 'INVESTIGATE' || cat.state === 'GO_SLEEP') investigating = true;
    }
    if (active === 0) {
      this.musicTension = 0.15;
      return;
    }
    let tension = clamp(1 - minDist / 10, 0, 1) * 0.62;
    if (chasing) tension += 0.32;
    else if (investigating) tension += 0.1;
    this.musicTension = clamp(tension, 0.15, 1);
  }

  // ---------------- 玩家、技能与挂点 ----------------

  private tickPlayer(p: Player, input: PlayerInput, dt: number) {
    p.exposeCd = Math.max(0, p.exposeCd - dt);
    p.stunHitCd = Math.max(0, p.stunHitCd - dt);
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
      if (p.casting.type === 'wind') this.clearWindLink();
      p.casting = null;
    }

    if (!p.alive) return;
    if (p.canAct && p.casting?.type === 'wind') {
      // 释放缠绕时定在原地旋转，不能滚动
      p.ball.spinInPlace();
    } else {
      const castingScale = p.casting ? SOLO.exposure.castingMoveScale : 1;
      this.wishBuf.copy(p.canAct ? input.wish : ZERO);
      p.ball.update(
        dt,
        this.wishBuf,
        castingScale,
        p.anchorId !== null ? SOLO.anchor.swingAirControl : undefined,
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
    const minRope = p.ball.radius + SOLO.anchor.minRopeMargin;
    if (p.anchorRope > minRope) {
      p.anchorRope = Math.max(minRope, p.anchorRope - SOLO.anchor.ropeSpeed * dt);
    }
  }

  /** 挂点放线：放长绳长，不超过末根毛线长度 */
  private relaxAnchor(p: Player, dt: number) {
    const anchor = p.anchorId !== null ? getAnchor(p.anchorId) : undefined;
    if (!anchor) {
      this.breakAnchor(p);
      return;
    }
    const maxRope = p.ball.lastStrandLen;
    if (p.anchorRope < maxRope) {
      p.anchorRope = Math.min(maxRope, p.anchorRope + SOLO.anchor.ropeSpeed * dt);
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
        if (c.type === 'wind') this.clearWindLink();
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
        if (!info.yarn && !info.anchor) {
          if (pressed.wind) this.toast('距离太远：靠近毛线或挂点');
          continue;
        }
        this.setWindLink(info);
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
        this.toast('收紧了线头');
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
    const wasAnchored = p.anchorId !== null;
    this.breakAnchor(p);
    p.setExposed(false);

    const lost = p.ball.takeOuterStrand(true);
    if (lost > 0) {
      // 仅线头露出时断开：毛线落在原地可拾回；挂点中断开直接丢失
      if (!wasAnchored) this.yarns.spawnExact(lost, p.ball.position);
      sfx.cut();
      this.toast(`断开了 ${lost.toFixed(1)} m 毛线`);
    }
  }

  private resolveWind(p: Player) {
    const locked = this.windTarget;
    this.clearWindLink();
    let yarn: YarnItem | null = null;
    let anchor: AnchorDef | null = null;

    if (locked) {
      if (locked.yarn && this.yarns.items.includes(locked.yarn)) yarn = locked.yarn;
      if (locked.anchor && this.canAttachAnchor(p, locked.anchor)) anchor = locked.anchor;
    }
    if (!yarn && !anchor) {
      const info = this.findWindTarget(p);
      yarn = info.yarn;
      anchor = info.anchor;
    }

    if (yarn) {
      p.ball.addStrand(yarn.len);
      this.yarns.remove(yarn);
      this.yarnCollected += yarn.len;
      sfx.pickup();
      this.toast(`捡到 ${yarn.len.toFixed(1)} m 毛线`);
      return;
    }
    if (anchor) {
      this.resolveAnchorWind(p, anchor);
      return;
    }
    sfx.windDone();
  }

  private resolveAnchorWind(p: Player, anchor: AnchorDef) {
    if (p.anchorId !== null) {
      sfx.warn();
      return;
    }
    if (!this.canAttachAnchor(p, anchor)) {
      this.toast('距离太远或被遮挡，缠不到挂点');
      return;
    }
    p.anchorId = anchor.id;
    const dist = Math.hypot(
      anchor.x - p.ball.position.x,
      anchor.y - p.ball.position.y,
      anchor.z - p.ball.position.z,
    );
    const minRope = p.ball.radius + SOLO.anchor.minRopeMargin;
    p.anchorRope = Math.min(p.ball.lastStrandLen, Math.max(minRope, dist));
    sfx.windDone();
    this.toast('缠住了挂点，按住缩紧/放松收放线');
  }

  private canAttachAnchor(p: Player, anchor: AnchorDef): boolean {
    const maxDist = p.ball.lastStrandLen;
    if (maxDist <= 0) return false;
    const pos = p.ball.position;
    const dist = Math.hypot(anchor.x - pos.x, anchor.y - pos.y, anchor.z - pos.z);
    if (dist > maxDist + 1e-4) return false;
    return hasLineOfSight(this.physics, pos, anchor, p.ball.body, SOLO.anchor.rayMargin);
  }

  private findWindTarget(p: Player): WindLink {
    const pos = p.ball.position;
    const EPS = 1e-4;
    let yarn: YarnItem | null = null;
    let anchor: AnchorDef | null = null;
    let bestD = Infinity;

    // 1. 散落毛线
    const footY = pos.y - p.ball.radius;
    const nearYarn = this.yarns.findNear(pos, SOLO.yarn.windRange, footY);
    if (nearYarn) {
      const yp = nearYarn.pos;
      bestD = Math.hypot(yp.x - pos.x, yp.y - pos.y, yp.z - pos.z);
      yarn = nearYarn;
    }

    // 2. 挂点：必须比毛线更近才替换
    if (p.anchorId === null) {
      const maxDist = p.ball.lastStrandLen;
      if (maxDist > 0) {
        let bestA: AnchorDef | null = null;
        let bestAD = Math.min(maxDist, bestD - EPS) + EPS;
        if (bestD === Infinity) bestAD = maxDist + EPS;
        for (const a of ANCHORS) {
          const d = Math.hypot(a.x - pos.x, a.y - pos.y, a.z - pos.z);
          if (d >= bestAD) continue;
          if (!hasLineOfSight(this.physics, pos, a, p.ball.body, SOLO.anchor.rayMargin)) continue;
          bestAD = d;
          bestA = a;
        }
        if (bestA && bestAD < bestD - EPS) {
          anchor = bestA;
          yarn = null;
        }
      }
    }

    return { yarn, anchor };
  }

  private setWindLink(info: WindLink) {
    this.clearWindLink();
    this.windTarget = info;
    this.windLine = this.makeLinkLine(0xffd76a);
  }

  private clearWindLink() {
    this.windTarget = null;
    if (this.windLine) {
      this.disposeLine(this.windLine);
      this.windLine = null;
    }
  }

  private syncWindEffects() {
    if (!this.windTarget) return;
    const p = this.human;
    if (!p.casting || p.casting.type !== 'wind') {
      this.clearWindLink();
      return;
    }
    let end: THREE.Vector3 | null = null;
    if (this.windTarget.yarn) {
      if (!this.yarns.items.includes(this.windTarget.yarn)) {
        p.casting = null;
        this.clearWindLink();
        return;
      }
      end = this.windTarget.yarn.pos;
    } else if (this.windTarget.anchor) {
      if (!this.canAttachAnchor(p, this.windTarget.anchor)) {
        p.casting = null;
        this.clearWindLink();
        return;
      }
      const a = this.windTarget.anchor;
      end = new THREE.Vector3(a.x, a.y, a.z);
    }
    if (end && this.windLine) this.windLine.geometry.setFromPoints([p.ball.position, end]);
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

  private syncAnchorLine() {
    const p = this.human;
    const anchor = p.alive && p.anchorId !== null ? getAnchor(p.anchorId) : undefined;
    if (!anchor) {
      if (this.anchorLine) {
        this.disposeLine(this.anchorLine);
        this.anchorLine = null;
      }
      return;
    }
    if (!this.anchorLine) this.anchorLine = this.makeLinkLine(p.color);
    this.anchorLine.geometry.setFromPoints([
      p.ball.position,
      new THREE.Vector3(anchor.x, anchor.y, anchor.z),
    ]);
  }

  private applyAnchorLink(p: Player) {
    if (!p.alive || p.held || p.anchorId === null) return;
    const a = getAnchor(p.anchorId);
    if (!a) {
      this.breakAnchor(p);
      return;
    }
    applyAnchorConstraint(p.ball.body, a, p.anchorRope);
  }

  private breakAnchor(p: Player) {
    p.anchorId = null;
    p.anchorRope = 0;
  }

  /** 高亮当前最优先可缠绕的毛线或挂点（与技能实际选目标共用同一规则） */
  private updateWindHint(dt: number) {
    this.highlight.update(dt);
    const p = this.human;
    let pos: THREE.Vector3 | null = null;
    let size = 0.6;
    let color = 0xffd166;
    let label: string | null = null;

    if (p.alive && p.canAct && !p.casting && p.anchorId === null && p.cds.wind <= 0) {
      const info = this.findWindTarget(p);
      if (info.yarn) {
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

  // ---------------- 玩家状态 ----------------

  /** 变大后挤进家具/窄缝：持续一小段时间仍出不来就挪到最近空地 */
  private fixStuck(dt: number) {
    const p = this.human;
    if (!p.alive || p.held) {
      p.stuckT = 0;
      return;
    }
    const pos = p.ball.position;
    if (pos.y > p.ball.radius + 0.12) {
      p.stuckT = 0;
      return;
    }
    const wedgeTol = Math.min(0.08, Math.max(0.035, p.ball.radius * 0.22));
    const wedged =
      deeplyWedged(this.physics, p.ball.body, p.ball.radius) ||
      !this.room.ballFits(pos.x, pos.z, p.ball.radius, wedgeTol) ||
      p.ball.radius * 2 > this.room.headroomAt(pos.x, pos.z) - 0.02;
    if (!wedged) {
      p.stuckT = 0;
      return;
    }
    p.stuckT += dt;
    if (p.stuckT < 0.35) return;
    if (rescueToFreeSpot(p.ball.body, p.ball.radius, this.room)) {
      p.stuckT = 0;
      this.toast('从夹缝里脱身了');
    }
  }

  private exposePlayer(p: Player, reason: string) {
    if (p.exposed || !p.alive) return;
    p.setExposed(true);
    sfx.warn();
    this.toast(`你露出线头了（${reason}）`);
  }

  private checkImpact(p: Player, before: number) {
    if (p.exposeCd > 0 || p.held || p.ball.isHeld) return;
    const after = p.ball.speed;

    if (before > SOLO.exposure.impactSpeed && after < before * SOLO.exposure.impactDrop) {
      p.exposeCd = SOLO.exposure.rollCooldown;
      if (Math.random() < SOLO.exposure.impactChance) this.exposePlayer(p, '撞得太狠');
      return;
    }
    if (after > soloMaxSpeedOf(p.diameter) * SOLO.exposure.overspeedRatio) {
      p.exposeCd = SOLO.exposure.rollCooldown;
      if (Math.random() < SOLO.exposure.overspeedChance) this.exposePlayer(p, '滚得太快');
    }
  }

  private checkKnockable(p: Player) {
    if (p.ball.speed < SOLO.match.knockSpeed) return;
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

  // ---------------- 猫的接触与胜负 ----------------

  private onCatCatch(p: Player) {
    this.timesCaught++;
    this.breakAnchor(p);
    this.clearWindLink();
    this.toast('被猫抓住了！');
    screenShake(1.2);
  }

  private handleCatContact(p: Player, speed: number, grounded: boolean) {
    if (p.held || !p.alive) return;
    const bp = p.ball.position;
    const stunCfg = SOLO.cat.stun;
    const canStunNow =
      p.diameter >= stunCfg.diameter &&
      speed >= stunCfg.minSpeed &&
      grounded &&
      p.anchorId === null;

    for (const cat of this.cats) {
      const cp = cat.position;
      const dx = bp.x - cp.x;
      const dz = bp.z - cp.z;
      const dist = Math.hypot(dx, dz);
      const dy = bp.y - p.ball.radius - cp.y;
      const reach = p.ball.radius + cat.bodyRadius;
      if (dist > reach || dy > SOLO.cat.catchHeight || dy < -0.6) continue;

      // 1. 达到撞晕条件：优先撞晕（包括睡着或刚惊醒的猫）
      if (canStunNow && p.stunHitCd <= 0 && !cat.isImmune) {
        const wasSleeping = cat.isSleeping;
        if (cat.stun(stunCfg.duration)) {
          p.stunHitCd = stunCfg.hitCooldown;
          const bv = p.ball.body.linvel();
          if (dist > 1e-3) {
            p.ball.body.setLinvel(
              {
                x: bv.x * 0.35 - (dx / dist) * stunCfg.bounce,
                y: bv.y,
                z: bv.z * 0.35 - (dz / dist) * stunCfg.bounce,
              },
              true,
            );
          } else {
            p.ball.body.setLinvel({ x: bv.x * 0.3, y: bv.y, z: bv.z * 0.3 }, true);
          }
          sfx.impact();
          screenShake(1.3);
          const allDown = this.cats.every((c) => c.isStunned);
          this.toast(
            allDown
              ? '撞晕了最后一只猫！'
              : wasSleeping
                ? '在睡梦中撞晕了一只猫！'
                : '撞晕了一只猫！',
          );
          continue;
        }
      }

      // 2. 睡着但没达到撞晕条件：惊醒并短暂警觉
      if (cat.isSleeping) {
        cat.startleWake({ x: bp.x, z: bp.z });
        this.toast('猫被惊醒了！');
        continue;
      }

      // 3. 清醒且未达到撞晕条件：接触会被猫抓住
      if (!cat.isStunned && !canStunNow) {
        if (cat.tryGrab(p)) break;
        if (this.bumpNoticeCd <= 0 && cat.state !== 'RETREAT' && speed > 0.6) {
          this.bumpNoticeCd = 2.2;
          if (p.diameter < stunCfg.diameter) {
            this.toast(`体型不足（需直径 ${stunCfg.diameter.toFixed(2)} m），撞不晕猫`);
          } else {
            this.toast(`滚得太慢（需 ${stunCfg.minSpeed.toFixed(1)} m/s），撞不晕猫`);
          }
        }
      }
    }
  }

  private endMatch(won: boolean, reason: 'win' | 'yarn') {
    if (this.over) return;
    this.over = true;
    catVoice.purrStop();
    if (!won) this.human.eliminate();
    if (won) sfx.win();
    else sfx.lose();
    const res: RoundResult = {
      won,
      reason,
      time: this.timeElapsed,
      yarnCollected: this.yarnCollected,
      timesCaught: this.timesCaught,
      catsStunned: this.cats.filter((c) => c.isStunned).length,
      totalCats: this.cats.length,
    };
    this.onEnd?.(res);
  }

  /** 猫玩耍时始终把球放在猫所在的台面或地面上，避免被塞进墙里 */
  private setSafeHeldPosition(p: Player, catPos: THREE.Vector3, t: number, yaw: number) {
    const radius = p.ball.radius;
    const cycle = t % 2.5;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const sx = Math.cos(yaw);
    const sz = -Math.sin(yaw);
    let forward: number;
    let side: number;
    let lift: number;

    if (cycle < 0.8) {
      forward = 0.44;
      side = 0;
      lift = Math.abs(Math.sin(t * 12)) * 0.2;
    } else if (cycle < 1.65) {
      const u = (cycle - 0.8) / 0.85;
      forward = 0.44 + u * 0.1;
      side = 0;
      lift = Math.sin(u * Math.PI) * 0.7;
    } else {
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
          SOLO.world.width - margin,
        );
        const z = THREE.MathUtils.clamp(
          catPos.z + fz * forward * scale + sz * s * scale,
          margin,
          SOLO.world.depth - margin,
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
    const count = wasExposed
      ? randInt(SOLO.cat.stealExposedMin, SOLO.cat.stealExposedMax)
      : randInt(SOLO.cat.stealNormalMin, SOLO.cat.stealNormalMax);
    for (let i = 0; i < count; i++) {
      const v = p.ball.takeOuterStrand(true);
      if (v <= 0) break;
      drops.push(v);
    }

    const pp = p.ball.position;
    let dx = pp.x - catPos.x;
    let dz = pp.z - catPos.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;

    p.held = false;
    p.ball.endHold(dx * 3.4, dz * 3.4);
    sfx.release();

    for (let i = 0; i < drops.length; i++) this.yarns.spawn(1, pp);

    this.toast(
      drops.length > 0
        ? `被猫抢走 ${drops.length} 根毛线，快去捡回来`
        : '被猫戏弄了一番',
    );
    this.toast('猫玩腻了，厌烦地走开了');
  }
}

export function catStateLabel(state: CatState): string {
  switch (state) {
    case 'PATROL':
      return '巡逻';
    case 'INVESTIGATE':
      return '调查';
    case 'CHASE':
    case 'POUNCE':
      return '追击';
    case 'PLAY':
      return '玩耍';
    case 'RETREAT':
      return '撤离';
    case 'DODGE':
      return '躲避';
    case 'GO_SLEEP':
      return '困了';
    case 'SLEEP':
      return '睡觉';
    case 'STUNNED':
      return '眩晕';
  }
}
