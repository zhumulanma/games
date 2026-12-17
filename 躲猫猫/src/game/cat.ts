import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, clamp } from '../config';
import type { Player } from './player';
import type { Room } from '../scene/room';
import { NavGrid, type NavPoint } from '../shared/navGrid';
import {
  CatSurfacePlanner,
  type JumpPoint,
  type SurfaceEdge,
} from '../shared/catJump';
import { sfx } from '../audio/sfx';
import { catVoice } from '../audio/catVoice';
import { CatModel } from './catModel';

export type CatState = 'PATROL' | 'CHASE' | 'POUNCE' | 'PLAY' | 'RETREAT';

const { width: W, depth: D } = CONFIG.world;

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** 由系统控制的猫：巡逻 → 追击 → 扑击 → 抓住玩耍 */
export class Cat {
  readonly group = new THREE.Group();
  readonly body: RAPIER.RigidBody;

  state: CatState = 'PATROL';
  target: Player | null = null;

  onCatch?: (p: Player) => void;
  onPlayTick?: (p: Player, catPos: THREE.Vector3, t: number, yaw: number) => void;
  onPlayEnd?: (p: Player, catPos: THREE.Vector3, wasExposed: boolean) => void;

  private readonly pos = new THREE.Vector3(6, 0, 1.0);
  private yaw = 0;
  private t = 0;
  private goal = new THREE.Vector3(6, 0, 1.0);
  private patrolTimer = 0;
  private playTarget: Player | null = null;
  /** 抓住瞬间是否已经露出线头（决定损失根数） */
  private playWasExposed = false;
  private bored: Player | null = null;
  /** 厌烦剩余时间：期间完全忽略该玩家 */
  private boredT = 0;
  private lostT = 0;
  private pounceCd = 0;
  private pouncePhase: 'windup' | 'dash' = 'windup';
  private readonly pounceDir = new THREE.Vector3(0, 0, 1);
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
  /** 立体表面图与跨表面路径 */
  private readonly planner: CatSurfacePlanner;
  private plan: SurfaceEdge[] | null = null;
  private planKey = '';
  private planT = 0;
  private pendingJump: JumpPoint | null = null;

  private readonly telegraph: THREE.Mesh;
  private readonly model = new CatModel();
  private moveSpeed = 0;
  private meowT = 5 + Math.random() * 7;
  private alertCd = 0;
  private batT = 0;
  private playFxIndex = 0;
  private readonly playFxAt = [0.08, 0.86, 1.78];

  constructor(
    private readonly physics: RAPIER.World,
    private readonly room: Room,
    scene: THREE.Scene,
  ) {
    this.body = physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.pos.x, 0.48, this.pos.z),
    );
    physics.createCollider(RAPIER.ColliderDesc.capsule(0.18, 0.3).setFriction(0.6), this.body);

    this.nav = new NavGrid(W, D, (x, z, r) => room.isFreeForCat(x, z, r), CONFIG.cat.agentRadius, CONFIG.cat.navCell);
    this.planner = new CatSurfacePlanner(room.getPlatforms(), {
      width: W,
      depth: D,
      agentRadius: CONFIG.cat.agentRadius,
      jumpHeight: CONFIG.cat.jumpHeight,
      jumpRange: CONFIG.cat.jumpRange,
      landingInset: CONFIG.cat.landingInset,
      clearance: CONFIG.cat.jumpClearance,
    });
    this.group.add(this.model.group);
    this.telegraph = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.56, 28),
      new THREE.MeshBasicMaterial({
        color: 0xff5a4a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.telegraph.rotation.x = -Math.PI / 2;
    this.telegraph.visible = false;
    scene.add(this.telegraph);
    this.group.position.copy(this.pos);
    scene.add(this.group);
    this.pickGoal();
  }

  get position(): THREE.Vector3 {
    return new THREE.Vector3(this.pos.x, this.pos.y, this.pos.z);
  }

  update(dt: number, players: Player[]) {
    const startX = this.pos.x;
    const startZ = this.pos.z;
    this.t += dt;
    this.pounceCd = Math.max(0, this.pounceCd - dt);
    this.recoverT = Math.max(0, this.recoverT - dt);
    this.alertCd = Math.max(0, this.alertCd - dt);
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
      switch (this.state) {
        case 'PATROL':
          this.tickPatrol(dt, players);
          break;
        case 'CHASE':
          this.tickChase(dt, players);
          break;
        case 'POUNCE':
          this.tickPounce(dt);
          break;
        case 'PLAY':
          this.tickPlay(dt);
          break;
        case 'RETREAT':
          this.tickRetreat(dt);
          break;
      }
      this.integrateVertical(dt);
      this.updateTelegraph();
    }

    this.group.position.set(this.pos.x, this.pos.y, this.pos.z);
    this.group.rotation.y = this.yaw;

    // 用实际位移驱动步态，救援/攀爬等瞬移会被限幅
    const speed = Math.min(Math.hypot(this.pos.x - startX, this.pos.z - startZ) / Math.max(dt, 1e-4), 8);
    this.moveSpeed += (speed - this.moveSpeed) * Math.min(1, dt * 12);

    this.model.update(dt, {
      state: this.state,
      pouncePhase: this.state === 'POUNCE' ? this.pouncePhase : undefined,
      speed: this.moveSpeed,
      t: this.t,
      airborne: this.jump?.phase === 'air',
      lookAt: this.state === 'PATROL' ? null : this.focusTarget(),
    });

    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.48, z: this.pos.z });
  }

  /** 当前关注的玩家位置，用于头部追踪 */
  private focusTarget(): THREE.Vector3 | null {
    const p = this.state === 'PLAY' ? this.playTarget : this.target;
    return p && p.alive ? p.ball.position : null;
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
        sfx.catJump();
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
      catVoice.landing();
    }
  }

  private integrateVertical(dt: number) {
    const ground = this.room.supportHeightAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y > ground + 0.02) {
      this.vy += CONFIG.world.gravity * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= ground) {
        const impact = -this.vy;
        this.pos.y = ground;
        this.vy = 0;
        if (impact > 2.2) catVoice.landing();
      }
    } else if (this.pos.y < ground) {
      // 小幅抬升到台面（如 5 mm 高的桥板边缘）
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

  /** 在当前平台范围内朝目标点移动，避免直线追击掉下平台 */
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

  private updateTelegraph() {
    if (this.state !== 'POUNCE' || this.pouncePhase !== 'windup') {
      this.telegraph.visible = false;
      return;
    }
    const k = Math.min(1, this.t / CONFIG.cat.pounceWindup);
    this.telegraph.visible = true;
    this.telegraph.position.set(
      this.pos.x + this.pounceDir.x * 0.9,
      this.pos.y + 0.03,
      this.pos.z + this.pounceDir.z * 0.9,
    );
    this.telegraph.scale.setScalar(0.7 + k * 0.6);
    (this.telegraph.material as THREE.MeshBasicMaterial).opacity = 0.25 + k * 0.5;
  }

  // ---------------- 状态 ----------------

  private tickPatrol(dt: number, players: Player[]) {
    this.refreshBored();
    const seen = this.findVisible(players);
    if (seen) {
      this.state = 'CHASE';
      this.target = seen;
      this.lostT = 0;
      this.t = 0;
      if (this.alertCd <= 0) {
        this.alertCd = 2.5;
        const bp = seen.ball.position;
        const d = Math.hypot(bp.x - this.pos.x, bp.z - this.pos.z);
        if (d > 4.5) catVoice.yowl();
        else catVoice.trill();
        this.model.voice('chirp');
      }
      return;
    }

    // 巡逻时偶尔轻叫一声，增强存在感
    this.meowT -= dt;
    if (this.meowT <= 0) {
      this.meowT = 7 + Math.random() * 9;
      catVoice.meow(0);
      this.model.voice('meow');
    }

    this.patrolTimer -= dt;
    if (this.patrolTimer <= 0 || Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z) < 0.45) {
      this.pickGoal();
    }
    // 在平台上巡逻时朝目标走，离开边缘后由重力落回地面
    if (this.pos.y > 0.3) this.moveToward(this.goal.x, this.goal.z, CONFIG.cat.patrolSpeed, dt, 0.4);
    else this.navigate(this.goal.x, this.goal.z, CONFIG.cat.patrolSpeed, dt, 0.4);
  }

  private tickChase(dt: number, players: Player[]) {
    let p = this.target;
    if (!p || !p.alive || p.held) {
      this.toPatrol();
      return;
    }
    if (!this.canSee(p)) {
      const closer = this.findVisible(players);
      if (closer) this.target = closer;
    }
    p = this.target;
    if (!p) {
      this.toPatrol();
      return;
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

    // 空中下落阶段：只做水平修正，落地后继续按表面图追击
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

    // 目标在另一个高度层：按表面图走桥 / 跳跃 / 下落
    if (curSurface !== targetSurface) {
      this.tickSurfaceChase(p, bp, curSurface, targetSurface, dist, dt);
      return;
    }

    // 同一表面
    this.unreachableT = 0;
    this.plan = null;
    this.planKey = '';
    this.pendingJump = null;

    // 目标钻进猫进不去的窄缝：在缝口守一会儿就失去兴趣（仅地面目标）
    if (targetSurface === 0 && this.nav.distanceToWalkable(bp.x, bp.z) > 0.25) {
      this.unreachableT += dt;
      if (this.unreachableT > 2.6) {
        this.bored = p;
        this.boredT = Math.max(this.boredT, 3);
        this.toPatrol();
        return;
      }
    }

    // 贴到目标身边直接抓住
    if (!p.held && dy <= CONFIG.cat.catchHeight && dy >= -0.35 && dist < CONFIG.cat.catchRadius * 0.75) {
      this.catch(p);
      return;
    }

    if (dy <= CONFIG.cat.catchHeight && dist < CONFIG.cat.pounceRange && this.pounceCd <= 0 && dist > 1e-3) {
      this.state = 'POUNCE';
      this.pouncePhase = 'windup';
      this.t = 0;
      this.pounceDir.set(dx / dist, 0, dz / dist);
      sfx.pounce();
      sfx.chatter();
      this.model.voice('chatter');
      return;
    }

    if (targetSurface === 0) {
      this.navigate(bp.x, bp.z, CONFIG.cat.chaseSpeed, dt, 0.45);
    } else if (dist > 0.45) {
      // 同平台追击：限制在平台范围内，避免直线追出边缘
      this.steerOnSurface(curSurface, bp.x, bp.z, CONFIG.cat.chaseSpeed, dt, 0.45);
    }
  }

  /** 跨表面追击：执行表面图给出的第一条 walk / jump / drop 转移 */
  private tickSurfaceChase(
    p: Player,
    bp: THREE.Vector3,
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
      // 无法到达：原地观察一会儿后放弃
      this.unreachableT += dt;
      if (dist > 1e-3) {
        this.faceDir((bp.x - this.pos.x) / dist, (bp.z - this.pos.z) / dist, dt, 8);
      }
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

    // 上跳：先走到起跳点，蓄力后起跳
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
    if (!p || !p.alive) {
      this.toPatrol();
      return;
    }

    if (this.pouncePhase === 'windup') {
      this.faceDir(this.pounceDir.x, this.pounceDir.z, dt, 18);
      if (this.t >= CONFIG.cat.pounceWindup) {
        this.pouncePhase = 'dash';
        this.t = 0;
        catVoice.hiss();
        catVoice.growl();
        sfx.swipe();
        this.model.voice('hiss');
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
      catVoice.pain();
    }
  }

  private tickPlay(dt: number) {
    const p = this.playTarget;
    if (!p || !p.alive) {
      this.playTarget = null;
      this.toPatrol();
      return;
    }
    this.onPlayTick?.(p, this.pos, this.t, this.yaw);

    // 玩耍音效：喵叫/撒娇交替 + 爪子拍球
    while (this.playFxIndex < this.playFxAt.length && this.t >= this.playFxAt[this.playFxIndex]) {
      if (this.playFxIndex % 2 === 0) {
        catVoice.meow(0.12);
        this.model.voice('meow');
      } else {
        catVoice.chirp();
        this.model.voice('chirp');
      }
      this.playFxIndex++;
    }
    this.batT -= dt;
    if (this.batT <= 0) {
      this.batT = 0.36;
      catVoice.toy();
    }

    if (this.t >= CONFIG.cat.playDuration) {
      this.playTarget = null;
      catVoice.purrStop();
      catVoice.meow(0.1);
      this.model.voice('meow');
      this.onPlayEnd?.(p, this.pos, this.playWasExposed);
      this.target = null;
      this.bored = p;
      this.boredT = CONFIG.cat.boredCooldown;
      this.state = 'RETREAT';
      this.t = 0;
      this.pounceCd = 2;
      this.patrolTimer = 0;
    }
  }

  private tickRetreat(dt: number) {
    const p = this.bored;
    if (!p || !p.alive) {
      this.bored = null;
      this.toPatrol();
      return;
    }
    const bp = p.ball.position;
    const dx = this.pos.x - bp.x;
    const dz = this.pos.z - bp.z;
    const dist = Math.hypot(dx, dz);
    if (dist >= CONFIG.cat.boredDistance) {
      // 已经拉开距离就结束撤离，但仍保持对该玩家的厌烦倒计时
      this.toPatrol();
      return;
    }
    const ux = dx / dist;
    const uz = dz / dist;
    if (this.pos.y > 0.3) {
      this.moveToward(this.pos.x + ux * 1.2, this.pos.z + uz * 1.2, CONFIG.cat.retreatSpeed, dt, 0);
    } else {
      this.navigate(
        this.pos.x + ux * 1.2,
        this.pos.z + uz * 1.2,
        CONFIG.cat.retreatSpeed,
        dt,
        0,
      );
    }
    if (this.t >= CONFIG.cat.boredDuration) {
      // 撤离超时也先巡逻，但在真正拉开距离前仍忽略这个目标。
      this.target = null;
      this.state = 'PATROL';
      this.t = 0;
      this.patrolTimer = 0;
    }
  }

  private refreshBored() {
    if (!this.bored) return;
    if (!this.bored.alive || this.boredT <= 0) {
      this.bored = null;
      this.boredT = 0;
    }
  }

  private catch(p: Player) {
    this.state = 'PLAY';
    this.t = 0;
    this.playTarget = p;
    this.playWasExposed = p.exposed;
    p.held = true;
    p.casting = null;
    // 被猫攻击有几率露出线头
    if (Math.random() < CONFIG.cat.exposeChance) p.setExposed(true);
    p.ball.beginHold();
    sfx.caught();
    catVoice.growl();
    catVoice.meow(0.6);
    this.model.voice('growl');
    this.playFxIndex = 0;
    this.batT = 0.2;
    catVoice.purrStart();
    this.onCatch?.(p);
  }

  private toPatrol() {
    catVoice.purrStop();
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

  // ---------------- 感知 ----------------

  private findVisible(players: Player[]): Player | null {
    let best: Player | null = null;
    let bestD = Infinity;
    for (const p of players) {
      if (!p.alive || p.held || p === this.bored) continue;
      if (!this.canSee(p)) continue;
      const bp = p.ball.position;
      const d = Math.hypot(bp.x - this.pos.x, bp.z - this.pos.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private canSee(p: Player): boolean {
    const bp = p.ball.position;
    // 墙高范围内的高处目标都能看见，是否可达交给表面图判断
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

  // ---------------- 移动 ----------------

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

  /** 原地打转/顶墙时丢弃当前路径，连续多次则换巡逻点或放弃追击 */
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

  /** 按猫的真实横向体积检测静态场景，防止穿墙或挤进窄缝 */
  private moveSafely(ux: number, uz: number, distance: number) {
    const nx = clamp(this.pos.x + ux * distance, 0.4, W - 0.4);
    const nz = clamp(this.pos.z + uz * distance, 0.4, D - 0.4);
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
        const x = clamp(this.pos.x + Math.cos(a) * r, 0.4, W - 0.4);
        const z = clamp(this.pos.z + Math.sin(a) * r, 0.4, D - 0.4);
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
    const targetYaw = Math.atan2(ux, uz);
    this.yaw = lerpAngle(this.yaw, targetYaw, 1 - Math.exp(-dt * rate));
  }

  private pickGoal() {
    for (let i = 0; i < 24; i++) {
      const p = this.nav.randomWalkable();
      if (!p) break;
      if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 1.5) continue;
      this.goal.set(p.x, 0, p.z);
      this.patrolTimer = CONFIG.cat.patrolMin + Math.random() * (CONFIG.cat.patrolMax - CONFIG.cat.patrolMin);
      this.path.length = 0;
      this.repathT = 0;
      return;
    }
    this.patrolTimer = 1.5;
  }
}
