import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, clamp } from '../config';
import type { BallPhysics, Vector3 } from '../shared/ballPhysics';
import type { RoomPhysics } from '../shared/roomPhysics';
import type { CatSnapshot } from '../shared/protocol';
import { NavGrid, type NavPoint } from '../shared/navGrid';
import { CatSurfacePlanner, type JumpPoint, type SurfaceEdge } from '../shared/catJump';

export interface CatTarget {
  playerId: number;
  ball: BallPhysics;
  eliminated: boolean;
  held: boolean;
  exposed?: boolean;
}

type CatState = CatSnapshot['state'];

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** 服务端权威猫 AI，逻辑与单人模式一致 */
export class ServerCat {
  readonly body: RAPIER.RigidBody;
  state: CatState = 'PATROL';
  target: CatTarget | null = null;

  onCatch?: (p: CatTarget) => void;
  onPlayTick?: (p: CatTarget, catPos: Vector3, t: number, yaw: number) => void;
  onPlayEnd?: (p: CatTarget, catPos: Vector3, wasExposed: boolean) => void;

  private readonly pos = { x: 6, y: 0, z: 1 };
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

  constructor(private readonly physics: RAPIER.World, private readonly room: RoomPhysics) {
    this.body = physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.pos.x, 0.36, this.pos.z),
    );
    physics.createCollider(RAPIER.ColliderDesc.capsule(0.18, 0.18).setFriction(0.6), this.body);
    this.nav = new NavGrid(
      CONFIG.world.width,
      CONFIG.world.depth,
      (x, z, r) => this.room.isFreeForCat(x, z, r),
      CONFIG.cat.agentRadius,
      CONFIG.cat.navCell,
    );
    this.planner = new CatSurfacePlanner(room.getPlatforms(), {
      width: CONFIG.world.width,
      depth: CONFIG.world.depth,
      agentRadius: CONFIG.cat.agentRadius,
      jumpHeight: CONFIG.cat.jumpHeight,
      jumpRange: CONFIG.cat.jumpRange,
      landingInset: CONFIG.cat.landingInset,
      clearance: CONFIG.cat.jumpClearance,
    });
    this.pickGoal();
  }

  update(dt: number, players: CatTarget[]) {
    this.t += dt;
    this.pounceCd = Math.max(0, this.pounceCd - dt);
    this.recoverT = Math.max(0, this.recoverT - dt);
    this.jumpCd = Math.max(0, this.jumpCd - dt);
    if (this.boredT > 0) {
      this.boredT = Math.max(0, this.boredT - dt);
      if (this.boredT <= 0) this.bored = null;
    }
    if (this.jump) {
      this.tickJump(dt);
    } else {
      // 从平台边缘落下时可能贴住桌腿/家具，先脱困再继续 AI
      if (this.state !== 'PLAY') this.rescueFromOverlap();
      if (this.state === 'PATROL') this.tickPatrol(dt, players);
      else if (this.state === 'CHASE') this.tickChase(dt, players);
      else if (this.state === 'POUNCE') this.tickPounce(dt);
      else this.tickPlay();
      this.integrateVertical(dt);
    }
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.36, z: this.pos.z });
  }

  get position(): Vector3 {
    return { x: this.pos.x, y: this.pos.y, z: this.pos.z };
  }

  snapshot(): CatSnapshot {
    const target = this.state === 'PLAY' ? this.playTarget : this.target;
    return {
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      yaw: this.yaw,
      state: this.state,
      targetId: target?.playerId,
      airborne: this.jump?.phase === 'air',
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
      if (j.t >= CONFIG.cat.jumpWindup) {
        j.phase = 'air';
        j.t = 0;
      }
      return;
    }
    const u = Math.min(1, j.t / CONFIG.cat.jumpDur);
    this.pos.x = j.fx + (j.tx - j.fx) * u;
    this.pos.z = j.fz + (j.tz - j.fz) * u;
    const base = j.fy + (j.ty - j.fy) * u;
    this.pos.y = base + CONFIG.cat.jumpPeak * 4 * u * (1 - u);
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
    this.jumpCd = CONFIG.cat.jumpCd;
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
    if (this.pos.y > 0.3) this.moveToward(this.goal.x, this.goal.z, CONFIG.cat.patrolSpeed, dt, 0.4);
    else this.navigate(this.goal.x, this.goal.z, CONFIG.cat.patrolSpeed, dt, 0.4);
  }

  private tickChase(dt: number, players: CatTarget[]) {
    let p = this.target;
    if (!p || p.eliminated || p.held) {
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

    this.lostT = this.canSee(p) ? 0 : this.lostT + dt;
    if (this.lostT > 2.2) {
      this.toPatrol();
      return;
    }

    const footY = bp.y - p.ball.radius;
    const dy = footY - this.pos.y;
    const supported = this.isSupported();

    if (!supported) {
      if (dist > 1e-3) {
        this.moveSafely(dx / dist, dz / dist, Math.min(CONFIG.cat.chaseSpeed * 0.6 * dt, dist));
        this.faceDir(dx / dist, dz / dist, dt, 10);
      }
      if (!p.held && dy <= CONFIG.cat.catchHeight && dy >= -2 && dist < CONFIG.cat.catchRadius * 0.75) {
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

    if (!p.held && dy <= CONFIG.cat.catchHeight && dy >= -0.35 && dist < CONFIG.cat.catchRadius * 0.75) {
      this.catch(p);
      return;
    }

    if (dy <= CONFIG.cat.catchHeight && dist < CONFIG.cat.pounceRange && this.pounceCd <= 0 && dist > 1e-3) {
      this.state = 'POUNCE';
      this.pouncePhase = 'windup';
      this.t = 0;
      this.pounceDir = { x: dx / dist, z: dz / dist };
      return;
    }

    if (targetSurface === 0) {
      this.navigate(bp.x, bp.z, CONFIG.cat.chaseSpeed, dt, 0.45);
    } else if (dist > 0.45) {
      this.steerOnSurface(curSurface, bp.x, bp.z, CONFIG.cat.chaseSpeed, dt, 0.45);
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
      this.planT = CONFIG.cat.repathInterval;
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
      this.moveToward(tx, tz, CONFIG.cat.chaseSpeed, dt, 0);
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
        this.moveSafely(ddx / l, ddz / l, Math.min(CONFIG.cat.chaseSpeed * dt, l));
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
      this.navigate(pj.takeoffX, pj.takeoffZ, CONFIG.cat.chaseSpeed, dt, 0.22);
    } else {
      this.steerOnSurface(curSurface, pj.takeoffX, pj.takeoffZ, CONFIG.cat.chaseSpeed, dt, 0.15);
    }
    if (this.jumpCd <= 0 && toTakeoff <= 0.3) {
      this.startJump(pj);
    }
  }

  private tickPounce(dt: number) {
    const p = this.target;
    if (!p || p.eliminated) {
      this.toPatrol();
      return;
    }
    if (this.pouncePhase === 'windup') {
      this.faceDir(this.pounceDir.x, this.pounceDir.z, dt, 18);
      if (this.t >= CONFIG.cat.pounceWindup) {
        this.pouncePhase = 'dash';
        this.t = 0;
      }
      return;
    }
    const speed = CONFIG.cat.pounceDist / CONFIG.cat.pounceDash;
    this.moveSafely(this.pounceDir.x, this.pounceDir.z, speed * dt);
    const bp = p.ball.position;
    const dy = bp.y - p.ball.radius - this.pos.y;
    if (
      !p.held &&
      dy <= CONFIG.cat.catchHeight &&
      dy >= -2 &&
      Math.hypot(bp.x - this.pos.x, bp.z - this.pos.z) < CONFIG.cat.catchRadius
    ) {
      this.catch(p);
      return;
    }
    if (this.t >= CONFIG.cat.pounceDash) {
      this.pounceCd = CONFIG.cat.pounceCd;
      this.recoverT = CONFIG.cat.pounceRecover;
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
    if (this.t >= CONFIG.cat.playDuration) {
      this.playTarget = null;
      this.onPlayEnd?.(p, this.pos, this.playWasExposed);
      this.target = null;
      this.bored = p;
      this.boredT = CONFIG.cat.boredCooldown;
      this.state = 'PATROL';
      this.t = 0;
      this.pounceCd = 2;
      this.patrolTimer = 0;
    }
  }

  private catch(p: CatTarget) {
    this.state = 'PLAY';
    this.t = 0;
    this.playTarget = p;
    this.playWasExposed = !!p.exposed;
    // 被猫攻击有几率露出线头
    if (Math.random() < CONFIG.cat.exposeChance) p.exposed = true;
    this.onCatch?.(p);
  }

  private toPatrol() {
    this.state = 'PATROL';
    this.target = null;
    this.playTarget = null;
    this.t = 0;
    this.lostT = 0;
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
    let best: CatTarget | null = null;
    let bestD = Infinity;
    for (const p of players) {
      if (p.eliminated || p.held || p === this.bored || !this.canSee(p)) continue;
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
    const bp = p.ball.position;
    if (bp.y - p.ball.radius - this.pos.y > CONFIG.cat.sightHeight) return false;
    const dx = bp.x - this.pos.x;
    const dz = bp.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > CONFIG.cat.sight || dist < 1e-3) return false;
    const fwdDot = (dx / dist) * Math.sin(this.yaw) + (dz / dist) * Math.cos(this.yaw);
    if (fwdDot < Math.cos((CONFIG.cat.fov * Math.PI) / 360)) return false;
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
      this.repathT = CONFIG.cat.repathInterval;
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
      if (this.stuckT >= CONFIG.cat.stuckLimit) {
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
      new RAPIER.Ball(CONFIG.cat.agentRadius),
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
      this.patrolTimer = CONFIG.cat.patrolMin + Math.random() * (CONFIG.cat.patrolMax - CONFIG.cat.patrolMin);
      this.path.length = 0;
      this.repathT = 0;
      return;
    }
    this.patrolTimer = 1.5;
  }
}
