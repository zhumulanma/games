import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, clamp } from '../config';
import { SOLO } from '../config.solo';
import type { BallPhysics, Vector3 } from '../shared/ballPhysics';
import type { RoomPhysics } from '../shared/roomPhysics';
import type { CatSnapshot, CatState } from '../shared/protocol';
import { NavGrid, type NavPoint } from '../shared/navGrid';
import { CatSurfacePlanner, type JumpPoint, type SurfaceEdge } from '../shared/catJump';

export interface CatTarget {
  playerId: number;
  ball: BallPhysics;
  eliminated: boolean;
  held: boolean;
  exposed?: boolean;
}

export interface CatNoise {
  x: number;
  z: number;
  radius: number;
  big: boolean;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function isBigPlayer(p: CatTarget): boolean {
  return p.ball.diameter >= SOLO.cat.stun.diameter;
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** 服务端权威猫 AI，逻辑与单人模式一致 */
export class ServerCat {
  readonly body: RAPIER.RigidBody;
  readonly bodyRadius = SOLO.cat.bodyRadius;
  state: CatState = 'PATROL';
  target: CatTarget | null = null;

  onCatch?: (p: CatTarget) => void;
  onPlayTick?: (p: CatTarget, catPos: Vector3, t: number, yaw: number) => void;
  onPlayEnd?: (p: CatTarget, catPos: Vector3, wasExposed: boolean) => void;

  readonly id: number;
  private readonly restSpot: { x: number; z: number };
  private readonly pos: { x: number; y: number; z: number };
  private fatigue: number;
  private sleepT = 0;
  private wakeT = 0;
  private wakeGraceT = 0;
  private stunT = 0;
  private stunImmuneT = 0;
  private investigateT = 0;
  private lastHeard: { x: number; z: number } | null = null;
  private readonly dodgeDir = { x: 1, z: 0 };
  private dodgeT = 0;
  private yaw = 0;
  private t = 0;
  private goal = { x: 6, z: 1 };
  private patrolTimer = 0;
  private playTarget: CatTarget | null = null;
  /** 抓住瞬间是否已经露出线头 */
  private playWasExposed = false;
  private bored: CatTarget | null = null;
  /** 厌烦剩余时间：期间完全忽略该玩家 */
  private boredT = 0;
  private lostT = 0;
  private pounceCd = 0;
  private pouncePhase: 'windup' | 'dash' = 'windup';
  private pounceDir = { x: 0, z: 1 };
  /** 扑空后的懊恼恢复时间 */
  private recoverT = 0;
  private readonly nav: NavGrid;
  private path: NavPoint[] = [];
  private pathIndex = 0;
  private repathT = 0;
  private stuckT = 0;
  private stuckCount = 0;
  private unreachableT = 0;
  /** 跳跃过渡：先蓄力再抛物线腾空 */
  private jump: {
    phase: 'windup' | 'air';
    t: number;
    fx: number;
    fy: number;
    fz: number;
    tx: number;
    ty: number;
    tz: number;
  } | null = null;
  private jumpCd = 0;
  private vy = 0;
  private readonly planner: CatSurfacePlanner;
  private plan: SurfaceEdge[] | null = null;
  private planKey = '';
  private planT = 0;
  private pendingJump: JumpPoint | null = null;

  constructor(
    private readonly physics: RAPIER.World,
    private readonly room: RoomPhysics,
    id = 0,
    restSpot?: { x: number; z: number },
  ) {
    this.id = id;
    const spots = room.spawnPoints;
    const fallback = spots[(id + 1) % spots.length] ?? { x: 6, z: 1 };
    this.restSpot = { x: restSpot?.x ?? fallback.x, z: restSpot?.z ?? fallback.z };
    this.pos = { x: this.restSpot.x, y: 0, z: this.restSpot.z };
    this.goal = { x: this.restSpot.x, z: this.restSpot.z };
    this.fatigue = rand(SOLO.cat.fatigue.startMin, SOLO.cat.fatigue.startMax);
    this.body = physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.pos.x, 0.36, this.pos.z),
    );
    physics.createCollider(RAPIER.ColliderDesc.capsule(0.18, 0.18).setFriction(0.6), this.body);
    this.nav = new NavGrid(
      CONFIG.world.width,
      CONFIG.world.depth,
      (x, z, r) => this.room.isFreeForCat(x, z, r),
      SOLO.cat.agentRadius,
      SOLO.cat.navCell,
    );
    this.planner = new CatSurfacePlanner(room.getPlatforms(), {
      width: CONFIG.world.width,
      depth: CONFIG.world.depth,
      agentRadius: SOLO.cat.agentRadius,
      jumpHeight: SOLO.cat.jumpHeight,
      jumpRange: SOLO.cat.jumpRange,
      landingInset: SOLO.cat.landingInset,
      clearance: SOLO.cat.jumpClearance,
    });
    this.pickGoal();
  }

  /** 正在被猫抓住玩耍的玩家（若猫被撞晕需要释放） */
  get playVictim(): CatTarget | null {
    return this.playTarget;
  }

  get isStunned(): boolean {
    return this.state === 'STUNNED';
  }

  get isImmune(): boolean {
    return this.stunImmuneT > 0;
  }

  get isSleeping(): boolean {
    return this.state === 'SLEEP';
  }

  get stunLeft(): number {
    return this.state === 'STUNNED' ? Math.max(0, this.stunT) : 0;
  }

  get fatigueRatio(): number {
    return clamp(this.fatigue / SOLO.cat.fatigue.max, 0, 1);
  }

  update(dt: number, players: CatTarget[], noises: CatNoise[] = []) {
    this.t += dt;
    this.pounceCd = Math.max(0, this.pounceCd - dt);
    this.recoverT = Math.max(0, this.recoverT - dt);
    this.jumpCd = Math.max(0, this.jumpCd - dt);
    this.stunImmuneT = Math.max(0, this.stunImmuneT - dt);
    this.wakeGraceT = Math.max(0, this.wakeGraceT - dt);
    if (this.boredT > 0) {
      this.boredT = Math.max(0, this.boredT - dt);
      if (this.boredT <= 0) this.bored = null;
    }

    if (this.state === 'STUNNED') {
      this.tickStunned(dt);
      this.integrateVertical(dt);
    } else if (this.state === 'SLEEP') {
      this.hearNoise(dt, noises);
      if (this.state === 'SLEEP') this.tickSleep(dt);
      this.integrateVertical(dt);
    } else {
      this.wakeT = Math.max(0, this.wakeT - dt * 2);
      this.hearNoise(dt, noises);
      this.accumulateFatigue(dt);
      this.handleBigBallBehavior(players);
      if (this.jump) {
        this.tickJump(dt);
      } else {
        if (this.shouldCollapse()) this.goToSleep();
        if (this.state !== 'PLAY') this.rescueFromOverlap();
        switch (this.state) {
          case 'PATROL':
            this.tickPatrol(dt, players);
            break;
          case 'INVESTIGATE':
            this.tickInvestigate(dt, players);
            break;
          case 'CHASE':
            this.tickChase(dt, players);
            break;
          case 'POUNCE':
            this.tickPounce(dt);
            break;
          case 'PLAY':
            this.tickPlay();
            break;
          case 'RETREAT':
            this.tickRetreat(dt);
            break;
          case 'DODGE':
            this.tickDodge(dt);
            break;
          case 'GO_SLEEP':
            this.tickGoSleep(dt);
            break;
          default:
            break;
        }
        this.integrateVertical(dt);
      }
    }
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.36, z: this.pos.z });
  }

  get position(): Vector3 {
    return { x: this.pos.x, y: this.pos.y, z: this.pos.z };
  }

  snapshot(): CatSnapshot {
    const target = this.state === 'PLAY' ? this.playTarget : this.target;
    return {
      id: this.id,
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      yaw: this.yaw,
      state: this.state,
      targetId: target?.playerId,
      airborne: this.jump?.phase === 'air',
      stunLeft: this.stunLeft,
      fatigue: this.fatigueRatio,
    };
  }

  // ---------------- 垂直：跳跃与下落 ----------------

  private tickJump(dt: number) {
    const j = this.jump;
    if (!j) return;
    j.t += dt;
    const dx = j.tx - j.fx;
    const dz = j.tz - j.fz;
    if (Math.hypot(dx, dz) > 1e-3) this.faceDir(dx, dz, dt, 14);
    if (j.phase === 'windup') {
      if (j.t >= SOLO.cat.jumpWindup) {
        j.phase = 'air';
        j.t = 0;
      }
      return;
    }
    const u = Math.min(1, j.t / SOLO.cat.jumpDur);
    this.pos.x = j.fx + (j.tx - j.fx) * u;
    this.pos.z = j.fz + (j.tz - j.fz) * u;
    const base = j.fy + (j.ty - j.fy) * u;
    this.pos.y = base + SOLO.cat.jumpPeak * 4 * u * (1 - u);
    if (u >= 1) {
      this.pos.y = j.ty;
      this.vy = 0;
      this.jump = null;
    }
  }

  private integrateVertical(dt: number) {
    const ground = this.room.supportHeightAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y > ground + 0.02) {
      this.vy += CONFIG.world.gravity * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        this.vy = 0;
      }
    } else if (this.pos.y < ground) {
      this.pos.y = ground;
      this.vy = 0;
    } else {
      this.vy = 0;
    }
  }

  private isSupported(): boolean {
    const ground = this.room.supportHeightAt(this.pos.x, this.pos.z, this.pos.y);
    return Math.abs(this.pos.y - ground) <= 0.08;
  }

  private startJump(p: JumpPoint) {
    this.jump = {
      phase: 'windup',
      t: 0,
      fx: this.pos.x,
      fy: this.pos.y,
      fz: this.pos.z,
      tx: p.landingX,
      ty: p.landingY,
      tz: p.landingZ,
    };
    this.jumpCd = SOLO.cat.jumpCd;
    this.pendingJump = null;
    this.path.length = 0;
    this.stuckT = 0;
  }

  private steerOnSurface(surfaceId: number, tx: number, tz: number, speed: number, dt: number, stopDist = 0) {
    const s = this.planner.getSurface(surfaceId);
    if (!s) {
      this.moveToward(tx, tz, speed, dt, stopDist);
      return;
    }
    const m = Math.min(0.05, ((s.x1 - s.x0) / 2) * 0.8, ((s.z1 - s.z0) / 2) * 0.8);
    const cx = clamp(tx, s.x0 + m, s.x1 - m);
    const cz = clamp(tz, s.z0 + m, s.z1 - m);
    this.moveToward(cx, cz, speed, dt, stopDist);
  }

  private tickPatrol(dt: number, players: CatTarget[]) {
    const seen = this.findVisible(players);
    if (seen) {
      this.state = 'CHASE';
      this.target = seen;
      this.lostT = 0;
      this.t = 0;
      return;
    }
    this.patrolTimer -= dt;
    if (this.patrolTimer <= 0 || Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z) < 0.45) this.pickGoal();
    if (this.pos.y > 0.3) this.moveToward(this.goal.x, this.goal.z, SOLO.cat.patrolSpeed, dt, 0.4);
    else this.navigate(this.goal.x, this.goal.z, SOLO.cat.patrolSpeed, dt, 0.4);
  }

  private tickChase(dt: number, players: CatTarget[]) {
    let p = this.target;
    if (!p || p.eliminated || p.held || isBigPlayer(p)) {
      this.toPatrol();
      return;
    }
    const closer = this.findVisible(players);
    if (!this.canSee(p) && closer) {
      this.target = closer;
      p = closer;
    }
    const bp = p.ball.position;
    const dx = bp.x - this.pos.x;
    const dz = bp.z - this.pos.z;
    const dist = Math.hypot(dx, dz);

    // 扑空后先懊恼地停一会儿，给玩家拉开距离的机会
    if (this.recoverT > 0) {
      if (dist > 1e-3) this.faceDir(dx / dist, dz / dist, dt, 8);
      return;
    }

    const visible = this.canSee(p);
    if (visible) {
      this.lastHeard = { x: bp.x, z: bp.z };
      this.lostT = 0;
    } else {
      this.lostT += dt;
    }
    if (this.lostT > SOLO.cat.loseTime) {
      if (this.lastHeard) this.enterInvestigate();
      else this.toPatrol();
      return;
    }

    const footY = bp.y - p.ball.radius;
    const dy = footY - this.pos.y;
    const supported = this.isSupported();

    if (!supported) {
      if (dist > 1e-3) {
        this.moveSafely(dx / dist, dz / dist, Math.min(SOLO.cat.chaseSpeed * 0.6 * dt, dist));
        this.faceDir(dx / dist, dz / dist, dt, 10);
      }
      if (
        !p.held &&
        !isBigPlayer(p) &&
        this.wakeGraceT <= 0 &&
        dy <= SOLO.cat.catchHeight &&
        dy >= -2 &&
        dist < SOLO.cat.catchRadius * 0.75
      ) {
        this.catch(p);
      }
      return;
    }

    const targetSurface = this.planner.surfaceForFoot(bp.x, bp.z, footY);
    const curSurface = this.planner.surfaceAt(this.pos.x, this.pos.z, this.pos.y);

    if (curSurface !== targetSurface) {
      this.tickSurfaceChase(p, bp, curSurface, targetSurface, dist, dt);
      return;
    }

    this.unreachableT = 0;
    this.plan = null;
    this.planKey = '';
    this.pendingJump = null;

    if (targetSurface === 0 && this.nav.distanceToWalkable(bp.x, bp.z) > 0.25) {
      this.unreachableT += dt;
      if (this.unreachableT > 2.6) {
        this.bored = p;
        this.boredT = Math.max(this.boredT, 3);
        this.toPatrol();
        return;
      }
    }

    if (
      !p.held &&
      !isBigPlayer(p) &&
      this.wakeGraceT <= 0 &&
      dy <= SOLO.cat.catchHeight &&
      dy >= -0.35 &&
      dist < SOLO.cat.catchRadius * 0.75
    ) {
      this.catch(p);
      return;
    }

    if (dy <= SOLO.cat.catchHeight && dist < SOLO.cat.pounceRange && this.pounceCd <= 0 && dist > 1e-3) {
      this.state = 'POUNCE';
      this.pouncePhase = 'windup';
      this.t = 0;
      this.pounceDir = { x: dx / dist, z: dz / dist };
      return;
    }

    if (targetSurface === 0) {
      this.navigate(bp.x, bp.z, SOLO.cat.chaseSpeed, dt, 0.45);
    } else if (dist > 0.45) {
      this.steerOnSurface(curSurface, bp.x, bp.z, SOLO.cat.chaseSpeed, dt, 0.45);
    }
  }

  /** 跨表面追击：执行表面图给出的第一条 walk / jump / drop 转移 */
  private tickSurfaceChase(
    p: CatTarget,
    bp: Vector3,
    curSurface: number,
    targetSurface: number,
    dist: number,
    dt: number,
  ) {
    const key = `${curSurface}->${targetSurface}`;
    this.planT -= dt;
    if (this.planKey !== key || this.planT <= 0 || !this.plan || this.plan.length === 0) {
      if (this.planKey !== key) this.pendingJump = null;
      this.planKey = key;
      this.planT = SOLO.cat.repathInterval;
      this.plan = this.planner.plan(curSurface, targetSurface) ?? [];
    }
    const edge = this.plan[0];
    if (!edge) {
      this.unreachableT += dt;
      if (dist > 1e-3) this.faceDir((bp.x - this.pos.x) / dist, (bp.z - this.pos.z) / dist, dt, 8);
      if (this.unreachableT > 2.6) {
        this.bored = p;
        this.boredT = Math.max(this.boredT, 3);
        this.toPatrol();
      }
      return;
    }
    this.unreachableT = 0;

    if (edge.type === 'walk') {
      this.pendingJump = null;
      const next = this.planner.getSurface(edge.to);
      if (!next) return;
      const tx = clamp(bp.x, next.x0 + 0.05, next.x1 - 0.05);
      const tz = clamp(bp.z, next.z0 + 0.05, next.z1 - 0.05);
      // 朝下一块平台内部走，跨过重叠边缘后由表面检测自动切换
      this.moveToward(tx, tz, SOLO.cat.chaseSpeed, dt, 0);
      return;
    }

    if (edge.type === 'drop') {
      this.pendingJump = null;
      let wx = bp.x;
      let wz = bp.z;
      if (edge.to !== 0) {
        const next = this.planner.getSurface(edge.to);
        if (next) {
          wx = clamp(bp.x, next.x0 + 0.05, next.x1 - 0.05);
          wz = clamp(bp.z, next.z0 + 0.05, next.z1 - 0.05);
        }
      }
      const ddx = wx - this.pos.x;
      const ddz = wz - this.pos.z;
      const l = Math.hypot(ddx, ddz);
      if (l > 1e-3) {
        this.moveSafely(ddx / l, ddz / l, Math.min(SOLO.cat.chaseSpeed * dt, l));
        this.faceDir(ddx / l, ddz / l, dt, 10);
      }
      return;
    }

    if (!this.pendingJump) {
      if (edge.from === 0) {
        this.pendingJump = this.planner.groundJumpPoints(edge.to, this.pos.x, this.pos.z);
      } else if (edge.takeoffX !== undefined && edge.landingX !== undefined) {
        const toSurface = this.planner.getSurface(edge.to);
        if (toSurface) {
          this.pendingJump = {
            takeoffX: edge.takeoffX,
            takeoffZ: edge.takeoffZ!,
            landingX: edge.landingX,
            landingY: toSurface.top,
            landingZ: edge.landingZ!,
          };
        }
      }
      if (!this.pendingJump) {
        this.plan = null;
        this.planKey = '';
        this.planT = 0;
        return;
      }
    }

    const pj = this.pendingJump;
    const toTakeoff = Math.hypot(pj.takeoffX - this.pos.x, pj.takeoffZ - this.pos.z);
    if (edge.from === 0) {
      this.navigate(pj.takeoffX, pj.takeoffZ, SOLO.cat.chaseSpeed, dt, 0.22);
    } else {
      this.steerOnSurface(curSurface, pj.takeoffX, pj.takeoffZ, SOLO.cat.chaseSpeed, dt, 0.15);
    }
    if (this.jumpCd <= 0 && toTakeoff <= 0.3) {
      this.startJump(pj);
    }
  }

  private tickPounce(dt: number) {
    const p = this.target;
    if (!p || p.eliminated || isBigPlayer(p)) {
      this.toPatrol();
      return;
    }
    if (this.pouncePhase === 'windup') {
      this.faceDir(this.pounceDir.x, this.pounceDir.z, dt, 18);
      if (this.t >= SOLO.cat.pounceWindup) {
        this.pouncePhase = 'dash';
        this.t = 0;
      }
      return;
    }
    const speed = SOLO.cat.pounceDist / SOLO.cat.pounceDash;
    this.moveSafely(this.pounceDir.x, this.pounceDir.z, speed * dt);
    const bp = p.ball.position;
    const dy = bp.y - p.ball.radius - this.pos.y;
    if (
      !p.held &&
      !isBigPlayer(p) &&
      this.wakeGraceT <= 0 &&
      dy <= SOLO.cat.catchHeight &&
      dy >= -2 &&
      Math.hypot(bp.x - this.pos.x, bp.z - this.pos.z) < SOLO.cat.catchRadius
    ) {
      this.catch(p);
      return;
    }
    if (this.t >= SOLO.cat.pounceDash) {
      this.pounceCd = SOLO.cat.pounceCd;
      this.recoverT = SOLO.cat.pounceRecover;
      this.state = 'CHASE';
      this.t = 0;
    }
  }

  private tickPlay() {
    const p = this.playTarget;
    if (!p || p.eliminated) {
      this.playTarget = null;
      this.toPatrol();
      return;
    }
    this.onPlayTick?.(p, this.pos, this.t, this.yaw);
    if (this.t >= SOLO.cat.playDuration) {
      this.playTarget = null;
      this.onPlayEnd?.(p, this.pos, this.playWasExposed);
      this.target = null;
      this.bored = p;
      this.boredT = SOLO.cat.boredCooldown;
      this.state = 'RETREAT';
      this.t = 0;
      this.pounceCd = 2;
      this.patrolTimer = 0;
    }
  }

  private catch(p: CatTarget) {
    if (isBigPlayer(p) || this.wakeGraceT > 0) return;
    this.state = 'PLAY';
    this.t = 0;
    this.playTarget = p;
    this.playWasExposed = !!p.exposed;
    // 被猫攻击有几率露出线头
    if (Math.random() < SOLO.cat.exposeChance) p.exposed = true;
    this.onCatch?.(p);
  }

  // ---------------- 噪音、疲劳与睡眠 ----------------

  private hearNoise(dt: number, noises: CatNoise[]) {
    if (noises.length === 0) {
      if (this.state === 'SLEEP') this.wakeT = Math.max(0, this.wakeT - dt * 2);
      return;
    }
    if (this.bored && this.boredT > 0) return;

    if (this.state === 'SLEEP') {
      for (const n of noises) {
        if (n.radius < 0.2) continue;
        const d = Math.hypot(this.pos.x - n.x, this.pos.z - n.z);
        if (d <= n.radius * SOLO.cat.noise.wakeRadiusScale) {
          this.wakeT += dt;
          if (this.wakeT >= SOLO.cat.noise.wakeDelay) {
            if (n.big) this.wakeFromSleep(null);
            else this.wakeFromSleep({ x: n.x, z: n.z });
          }
          break;
        } else {
          this.wakeT = Math.max(0, this.wakeT - dt * 2);
        }
      }
      return;
    }
    if (this.state === 'CHASE' || this.state === 'POUNCE' || this.state === 'PLAY') return;

    // 找最响且在范围内的非大球噪音源
    let best: CatNoise | null = null;
    for (const n of noises) {
      if (n.big || n.radius < 0.2) continue;
      const d = Math.hypot(this.pos.x - n.x, this.pos.z - n.z);
      if (d > n.radius) continue;
      if (!best || n.radius > best.radius) best = n;
    }
    if (!best) return;

    const changed =
      !this.lastHeard || Math.hypot(this.lastHeard.x - best.x, this.lastHeard.z - best.z) > 0.35;
    if (changed) {
      const wasInvestigating = this.state === 'INVESTIGATE';
      this.lastHeard = { x: best.x, z: best.z };
      if (!wasInvestigating) this.enterInvestigate();
      else {
        this.investigateT = 0;
        this.path.length = 0;
        this.repathT = 0;
      }
    }
  }

  private accumulateFatigue(dt: number) {
    const f = SOLO.cat.fatigue;
    let gain = 0;
    if (this.state === 'PATROL') gain = f.patrolGain;
    else if (this.state === 'INVESTIGATE') gain = f.investigateGain;
    else if (this.state === 'CHASE' || this.state === 'POUNCE') gain = f.chaseGain;
    else if (this.state === 'RETREAT') gain = f.retreatGain;
    if (gain > 0) this.fatigue = Math.min(f.max, this.fatigue + gain * dt);
  }

  private shouldCollapse(): boolean {
    if (this.fatigue < SOLO.cat.fatigue.max) return false;
    return this.state === 'PATROL' || this.state === 'INVESTIGATE' || this.state === 'CHASE';
  }

  private goToSleep() {
    if (this.state === 'SLEEP' || this.state === 'STUNNED' || this.state === 'GO_SLEEP') return;
    this.state = 'GO_SLEEP';
    this.target = null;
    this.playTarget = null;
    this.lastHeard = null;
    this.t = 0;
    this.lostT = 0;
    this.investigateT = 0;
    this.path.length = 0;
    this.repathT = 0;
    this.plan = null;
    this.planKey = '';
    this.planT = 0;
    this.pendingJump = null;
  }

  private tickGoSleep(dt: number) {
    const dx = this.restSpot.x - this.pos.x;
    const dz = this.restSpot.z - this.pos.z;
    if (Math.hypot(dx, dz) <= SOLO.cat.restArrive) {
      this.startSleep();
      return;
    }
    if (this.pos.y > 0.3) this.moveToward(this.restSpot.x, this.restSpot.z, SOLO.cat.restSpeed, dt, 0.25);
    else this.navigate(this.restSpot.x, this.restSpot.z, SOLO.cat.restSpeed, dt, 0.25);
  }

  private startSleep() {
    this.state = 'SLEEP';
    this.sleepT = rand(SOLO.cat.fatigue.sleepMin, SOLO.cat.fatigue.sleepMax);
    this.wakeT = 0;
    this.t = 0;
    this.target = null;
    this.playTarget = null;
    this.lastHeard = null;
    this.path.length = 0;
    this.repathT = 0;
  }

  private tickSleep(dt: number) {
    this.sleepT -= dt;
    if (this.sleepT <= 0) this.wakeFromSleep(null);
  }

  private wakeFromSleep(at: { x: number; z: number } | null) {
    this.wakeT = 0;
    this.sleepT = 0;
    this.fatigue = SOLO.cat.fatigue.wakeFatigue;
    this.wakeGraceT = SOLO.cat.wakeGrace;
    this.t = 0;
    this.path.length = 0;
    this.repathT = 0;
    this.plan = null;
    this.planKey = '';
    this.planT = 0;
    this.investigateT = 0;
    if (at) {
      this.lastHeard = { x: at.x, z: at.z };
      this.state = 'INVESTIGATE';
    } else {
      this.lastHeard = null;
      this.toPatrol();
    }
  }

  /** 被滚动碰到但未达撞晕条件：从睡梦中惊醒 */
  startleWake(at: { x: number; z: number }) {
    if (this.state !== 'SLEEP') return;
    this.wakeFromSleep(at);
    this.wakeGraceT = SOLO.cat.wakeGrace;
  }

  /** 被足够大、足够快的滚动撞晕；眩晕中再次撞击可刷新时间 */
  stun(duration = SOLO.cat.stun.duration): boolean {
    if (this.stunImmuneT > 0) return false;
    if (this.state === 'STUNNED') {
      this.stunT = Math.max(this.stunT, duration);
      return true;
    }
    this.jump = null;
    this.vy = 0;
    this.state = 'STUNNED';
    this.stunT = duration;
    this.target = null;
    this.playTarget = null;
    this.bored = null;
    this.boredT = 0;
    this.lastHeard = null;
    this.wakeT = 0;
    this.t = 0;
    this.lostT = 0;
    this.path.length = 0;
    this.repathT = 0;
    this.plan = null;
    this.planKey = '';
    this.planT = 0;
    this.pendingJump = null;
    return true;
  }

  private tickStunned(dt: number) {
    this.stunT -= dt;
    if (this.stunT > 0) return;
    this.stunT = 0;
    this.stunImmuneT = SOLO.cat.stun.immuneAfter;
    this.wakeGraceT = SOLO.cat.wakeGrace;
    this.toPatrol();
  }

  /** 多猫之间保持最小间距 */
  separateFrom(others: ServerCat[]) {
    if (this.state === 'STUNNED' || this.state === 'SLEEP' || this.state === 'PLAY') return;
    const min = SOLO.cat.minSeparation;
    for (const other of others) {
      if (other === this || other.state === 'STUNNED') continue;
      const dx = this.pos.x - other.pos.x;
      const dz = this.pos.z - other.pos.z;
      const d = Math.hypot(dx, dz);
      if (d >= min) continue;
      if (d < 1e-3) {
        this.moveSafely(1, 0, 0.06);
        continue;
      }
      this.moveSafely(dx / d, dz / d, (min - d) * 0.5);
    }
  }

  private enterInvestigate() {
    this.state = 'INVESTIGATE';
    this.target = null;
    this.playTarget = null;
    this.t = 0;
    this.lostT = 0;
    this.investigateT = 0;
    this.unreachableT = 0;
    this.stuckT = 0;
    this.stuckCount = 0;
    this.path.length = 0;
    this.repathT = 0;
    this.plan = null;
    this.planKey = '';
    this.planT = 0;
    this.pendingJump = null;
    this.jump = null;
  }

  private tickInvestigate(dt: number, players: CatTarget[]) {
    const seen = this.findVisible(players);
    if (seen) {
      this.state = 'CHASE';
      this.target = seen;
      this.lostT = 0;
      this.t = 0;
      return;
    }
    if (!this.lastHeard) {
      this.toPatrol();
      return;
    }
    const snapped = this.nav.nearestWalkable(this.lastHeard.x, this.lastHeard.z, 4);
    const tx = snapped ? snapped.x : this.lastHeard.x;
    const tz = snapped ? snapped.z : this.lastHeard.z;
    const dist = Math.hypot(tx - this.pos.x, tz - this.pos.z);
    if (dist <= SOLO.cat.investigateArrive) {
      this.investigateT += dt;
      this.yaw += Math.sin(this.t * 2.4) * dt * 1.5;
      if (this.investigateT >= SOLO.cat.investigateLookTime) this.toPatrol();
      return;
    }
    this.investigateT = 0;
    if (this.pos.y > 0.3) this.moveToward(tx, tz, SOLO.cat.investigateSpeed, dt, 0.3);
    else this.navigate(tx, tz, SOLO.cat.investigateSpeed, dt, 0.3);
  }

  private tickRetreat(dt: number) {
    const p = this.bored;
    if (!p || p.eliminated) {
      this.bored = null;
      this.toPatrol();
      return;
    }
    const bp = p.ball.position;
    const dx = this.pos.x - bp.x;
    const dz = this.pos.z - bp.z;
    const dist = Math.hypot(dx, dz);
    if (dist >= SOLO.cat.boredDistance) {
      this.toPatrol();
      return;
    }
    const ux = dx / Math.max(dist, 1e-3);
    const uz = dz / Math.max(dist, 1e-3);
    if (this.pos.y > 0.3) this.moveToward(this.pos.x + ux * 1.2, this.pos.z + uz * 1.2, SOLO.cat.retreatSpeed, dt, 0);
    else this.navigate(this.pos.x + ux * 1.2, this.pos.z + uz * 1.2, SOLO.cat.retreatSpeed, dt, 0);
    if (this.t >= SOLO.cat.boredDuration) {
      this.toPatrol();
    }
  }

  /** 玩家达到撞晕体型后：放弃以该玩家为猎物，并闪避其滚动路径 */
  private handleBigBallBehavior(players: CatTarget[]) {
    const bigs = players.filter((p) => !p.eliminated && !p.held && isBigPlayer(p));
    if (bigs.length === 0) return;
    if (this.state === 'CHASE' || this.state === 'POUNCE' || this.state === 'INVESTIGATE') {
      this.jump = null;
      this.vy = 0;
      this.toPatrol();
    }
    if (this.state === 'PLAY' || this.state === 'STUNNED' || this.state === 'SLEEP' || this.state === 'GO_SLEEP') return;

    const W = CONFIG.world.width;
    const D = CONFIG.world.depth;
    for (const player of bigs) {
      const bp = player.ball.position;
      const r = player.ball.radius;
      let dx = this.pos.x - bp.x;
      let dz = this.pos.z - bp.z;
      let dist = Math.hypot(dx, dz);
      if (dist < 1e-3) {
        dx = Math.sin(this.yaw + Math.PI);
        dz = Math.cos(this.yaw + Math.PI);
        dist = 1;
      }
      const awayX = dx / dist;
      const awayZ = dz / dist;
      const lin = player.ball.body.linvel();
      const speed = Math.hypot(lin.x, lin.z);
      const clearance = r + SOLO.cat.bodyRadius + SOLO.cat.dodgeClearance;
      const near = r + SOLO.cat.dodgeProximity;

      let movingThreat = false;
      if (speed > 0.35) {
        const dirX = lin.x / speed;
        const dirZ = lin.z / speed;
        const relX = this.pos.x - bp.x;
        const relZ = this.pos.z - bp.z;
        const proj = relX * dirX + relZ * dirZ;
        const lateral = relX * -dirZ + relZ * dirX;
        const tHit = proj / speed;
        if (proj > -0.05 && tHit <= SOLO.cat.dodgeLookahead && Math.abs(lateral) <= clearance) {
          movingThreat = true;
        }
      }
      if (!movingThreat && dist > near) continue;

      const candidates: { x: number; z: number }[] = [];
      if (movingThreat) {
        const dirX = lin.x / speed;
        const dirZ = lin.z / speed;
        const relX = this.pos.x - bp.x;
        const relZ = this.pos.z - bp.z;
        const lateral = relX * -dirZ + relZ * dirX;
        const side = lateral >= 0 ? 1 : -1;
        const latX = -dirZ * side;
        const latZ = dirX * side;
        candidates.push({ x: latX, z: latZ });
        candidates.push({ x: latX + awayX * 0.6, z: latZ + awayZ * 0.6 });
        candidates.push({ x: -latX, z: -latZ });
        candidates.push({ x: -latX + awayX * 0.6, z: -latZ + awayZ * 0.6 });
      } else {
        const rot = 0.7;
        const cos = Math.cos(rot);
        const sin = Math.sin(rot);
        candidates.push({ x: awayX, z: awayZ });
        candidates.push({ x: awayX * cos - awayZ * sin, z: awayX * sin + awayZ * cos });
        candidates.push({ x: awayX * cos + awayZ * sin, z: -awayX * sin + awayZ * cos });
        candidates.push({ x: -awayZ, z: awayX });
        candidates.push({ x: awayZ, z: -awayX });
      }

      let dirX = awayX;
      let dirZ = awayZ;
      for (const c of candidates) {
        const len = Math.hypot(c.x, c.z);
        if (len < 0.2) continue;
        const nx = c.x / len;
        const nz = c.z / len;
        const tx = this.pos.x + nx * 0.95;
        const tz = this.pos.z + nz * 0.95;
        if (tx < 0.35 || tx > W - 0.35 || tz < 0.35 || tz > D - 0.35) continue;
        if (!this.room.isFreeForCat(tx, tz, SOLO.cat.agentRadius)) continue;
        dirX = nx;
        dirZ = nz;
        break;
      }

      if (this.state !== 'DODGE') {
        this.state = 'DODGE';
        this.target = null;
        this.playTarget = null;
        this.lastHeard = null;
        this.jump = null;
        this.vy = 0;
        this.t = 0;
        this.lostT = 0;
        this.stuckT = 0;
        this.stuckCount = 0;
        this.path.length = 0;
        this.repathT = 0;
        this.plan = null;
        this.planKey = '';
        this.planT = 0;
        this.pendingJump = null;
      }
      this.dodgeDir.x = dirX;
      this.dodgeDir.z = dirZ;
      this.dodgeT = SOLO.cat.dodgeTime;
    }
  }

  private tickDodge(dt: number) {
    this.dodgeT -= dt;
    if (this.dodgeT <= 0) {
      this.toPatrol();
      return;
    }
    this.moveToward(this.pos.x + this.dodgeDir.x, this.pos.z + this.dodgeDir.z, SOLO.cat.dodgeSpeed, dt, 0.04);
  }

  private toPatrol() {
    this.state = 'PATROL';
    this.target = null;
    this.playTarget = null;
    this.lastHeard = null;
    this.t = 0;
    this.lostT = 0;
    this.wakeT = 0;
    this.investigateT = 0;
    this.patrolTimer = 0;
    this.unreachableT = 0;
    this.stuckT = 0;
    this.stuckCount = 0;
    this.path.length = 0;
    this.repathT = 0;
    this.plan = null;
    this.planKey = '';
    this.planT = 0;
    this.pendingJump = null;
  }

  private findVisible(players: CatTarget[]): CatTarget | null {
    if (this.wakeGraceT > 0) return null;
    let best: CatTarget | null = null;
    let bestD = Infinity;
    for (const p of players) {
      if (p.eliminated || p.held || p === this.bored || isBigPlayer(p) || !this.canSee(p)) continue;
      const bp = p.ball.position;
      const d = Math.hypot(bp.x - this.pos.x, bp.z - this.pos.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private canSee(p: CatTarget): boolean {
    if (isBigPlayer(p)) return false;
    const bp = p.ball.position;
    if (bp.y - p.ball.radius - this.pos.y > SOLO.cat.sightHeight) return false;
    const dx = bp.x - this.pos.x;
    const dz = bp.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SOLO.cat.sight || dist < 1e-3) return false;
    const fwdDot = (dx / dist) * Math.sin(this.yaw) + (dz / dist) * Math.cos(this.yaw);
    if (fwdDot < Math.cos((SOLO.cat.fov * Math.PI) / 360)) return false;
    const origin = { x: this.pos.x, y: this.pos.y + 0.55, z: this.pos.z };
    let ax = bp.x - origin.x;
    let ay = bp.y - origin.y;
    let az = bp.z - origin.z;
    const len = Math.hypot(ax, ay, az) || 1;
    ax /= len;
    ay /= len;
    az /= len;
    const hit = this.physics.castRay(
      new RAPIER.Ray(origin, { x: ax, y: ay, z: az }),
      Math.max(len - 0.2, 0.1),
      true,
      undefined,
      undefined,
      undefined,
      this.body,
    );
    return !hit || hit.collider.handle === p.ball.colliderHandle;
  }

  /** 沿 A* 路径走向世界坐标 (tx,tz)，避免直线撞家具 */
  private navigate(tx: number, tz: number, speed: number, dt: number, stopDist: number) {
    const dist = Math.hypot(tx - this.pos.x, tz - this.pos.z);
    if (dist <= stopDist) {
      this.path.length = 0;
      return;
    }

    this.repathT -= dt;
    if (this.path.length === 0 || this.repathT <= 0) {
      this.repathT = SOLO.cat.repathInterval;
      const path = this.nav.findPath(this.pos.x, this.pos.z, tx, tz);
      this.path = path ?? [];
      this.pathIndex = 0;
    }

    while (this.pathIndex < this.path.length) {
      const wp = this.path[this.pathIndex];
      if (Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < 0.3) {
        this.pathIndex++;
        continue;
      }
      break;
    }

    let wx = tx;
    let wz = tz;
    if (this.pathIndex < this.path.length) {
      wx = this.path[this.pathIndex].x;
      wz = this.path[this.pathIndex].z;
    }

    let ux = wx - this.pos.x;
    let uz = wz - this.pos.z;
    const len = Math.hypot(ux, uz);
    if (len < 1e-4) return;
    ux /= len;
    uz /= len;

    const beforeX = this.pos.x;
    const beforeZ = this.pos.z;
    this.moveSafely(ux, uz, Math.min(speed * dt, len));
    this.faceDir(ux, uz, dt, 12);
    this.trackStuck(dt, speed, beforeX, beforeZ);
  }

  /** 平台上或短距离时直接直线移动 */
  private moveToward(tx: number, tz: number, speed: number, dt: number, stopDist: number) {
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const len = Math.hypot(dx, dz);
    if (len <= stopDist) return;
    const ux = dx / len;
    const uz = dz / len;
    const beforeX = this.pos.x;
    const beforeZ = this.pos.z;
    this.moveSafely(ux, uz, Math.min(speed * dt, len));
    this.faceDir(ux, uz, dt, 12);
    this.trackStuck(dt, speed, beforeX, beforeZ);
  }

  private trackStuck(dt: number, speed: number, beforeX: number, beforeZ: number) {
    const moved = Math.hypot(this.pos.x - beforeX, this.pos.z - beforeZ);
    if (moved < speed * dt * 0.3) {
      this.stuckT += dt;
      if (this.stuckT >= SOLO.cat.stuckLimit) {
        this.stuckT = 0;
        this.stuckCount++;
        this.path.length = 0;
        this.repathT = 0;
        if (this.stuckCount >= 3) {
          this.stuckCount = 0;
          if (this.state === 'PATROL') this.pickGoal();
          else this.toPatrol();
        }
      }
    } else {
      this.stuckT = 0;
      if (moved > speed * dt * 0.6) this.stuckCount = 0;
    }
  }

  private moveSafely(ux: number, uz: number, distance: number) {
    const nx = clamp(this.pos.x + ux * distance, 0.4, CONFIG.world.width - 0.4);
    const nz = clamp(this.pos.z + uz * distance, 0.4, CONFIG.world.depth - 0.4);
    if (this.canOccupy(nx, nz)) {
      this.pos.x = nx;
      this.pos.z = nz;
      return;
    }
    if (this.canOccupy(nx, this.pos.z)) {
      this.pos.x = nx;
      return;
    }
    if (this.canOccupy(this.pos.x, nz)) this.pos.z = nz;
  }

  /** 如果当前已和家具重叠（例如从桌面边缘落下贴住桌腿），就近挪到可站立点 */
  private rescueFromOverlap(): boolean {
    if (this.canOccupy(this.pos.x, this.pos.z)) return false;
    const step = 0.12;
    for (let r = step; r <= 1.5; r += step) {
      const n = Math.max(8, Math.ceil((r * Math.PI * 2) / step));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = clamp(this.pos.x + Math.cos(a) * r, 0.4, CONFIG.world.width - 0.4);
        const z = clamp(this.pos.z + Math.sin(a) * r, 0.4, CONFIG.world.depth - 0.4);
        if (!this.canOccupy(x, z)) continue;
        this.pos.x = x;
        this.pos.z = z;
        this.path.length = 0;
        this.repathT = 0;
        return true;
      }
    }
    return false;
  }

  private canOccupy(x: number, z: number): boolean {
    let blocked = false;
    this.physics.intersectionsWithShape(
      // 站在平台上时抬高探测球，避免被同一件家具的靠背/边缘误判为障碍
      { x, y: this.pos.y + (this.pos.y > 0.3 ? 0.5 : 0.36), z },
      { x: 0, y: 0, z: 0, w: 1 },
      new RAPIER.Ball(SOLO.cat.agentRadius),
      (collider) => {
        if (collider.parent()?.isFixed()) {
          blocked = true;
          return false;
        }
        return true;
      },
      undefined,
      undefined,
      undefined,
      this.body,
    );
    return !blocked;
  }

  private faceDir(ux: number, uz: number, dt: number, rate: number) {
    this.yaw = lerpAngle(this.yaw, Math.atan2(ux, uz), 1 - Math.exp(-dt * rate));
  }

  private pickGoal() {
    for (let i = 0; i < 24; i++) {
      const p = this.nav.randomWalkable();
      if (!p) break;
      if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 1.5) continue;
      this.goal = { x: p.x, z: p.z };
      this.patrolTimer = SOLO.cat.patrolMin + Math.random() * (SOLO.cat.patrolMax - SOLO.cat.patrolMin);
      this.path.length = 0;
      this.repathT = 0;
      return;
    }
    this.patrolTimer = 1.5;
  }
}
