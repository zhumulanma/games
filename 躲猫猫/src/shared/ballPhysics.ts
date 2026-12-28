/** 共享物理球体：纯物理，无渲染依赖 */

import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, diameterFromYarn, maxSpeedOf } from '../config';

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerInput {
  moveX: number;
  moveY: number;
  yaw: number;
  tighten: boolean;
  relax: boolean;
  wind: boolean;
  cut: boolean;
}

/** 纯物理毛线球（服务端/客户端共用） */
export class BallPhysics {
  readonly body: RAPIER.RigidBody;
  readonly strands: number[] = Array.from(
    { length: CONFIG.ball.startStrands },
    () => CONFIG.ball.startYarn / CONFIG.ball.startStrands,
  );

  private collider: RAPIER.Collider;
  private _diameter = diameterFromYarn(CONFIG.ball.startYarn);
  private held = false;
  private destroyed = false;

  constructor(
    private readonly world: RAPIER.World,
    spawn: Vector3,
  ) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setLinearDamping(CONFIG.ball.linearDamping)
        .setAngularDamping(0.25)
        .setCcdEnabled(true),
    );
    this.collider = this.buildCollider();
  }

  get yarn(): number {
    return this.strands.reduce((a, b) => a + b, 0);
  }

  get diameter(): number {
    return this._diameter;
  }

  /** 队列最后一条（最外层）毛线的长度 */
  get lastStrandLen(): number {
    return this.strands.length > 0 ? this.strands[this.strands.length - 1] : 0;
  }

  get radius(): number {
    return this._diameter / 2;
  }

  get colliderHandle(): number {
    return this.collider.handle;
  }

  get position(): Vector3 {
    return this.body.translation();
  }

  get velocity(): Vector3 {
    return this.body.linvel();
  }

  get speed(): number {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.z);
  }

  private buildCollider(): RAPIER.Collider {
    return this.world.createCollider(
      RAPIER.ColliderDesc.ball(this.radius)
        .setDensity(240)
        .setFriction(1.1)
        .setRestitution(0.12),
      this.body,
    );
  }

  private refreshSize() {
    const d = diameterFromYarn(this.yarn);
    if (Math.abs(d - this._diameter) < 1e-4) return;
    this._diameter = d;
    const r = this.radius;

    this.world.removeCollider(this.collider, true);
    this.collider = this.buildCollider();

    // 变大时把球往上抬一点，避免卡进地面
    const p = this.body.translation();
    const ray = new RAPIER.Ray(p, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(
      ray,
      r * 2 + 0.3,
      true,
      undefined,
      undefined,
      undefined,
      this.body,
    );
    if (hit && hit.timeOfImpact < r) {
      this.body.setTranslation({ x: p.x, y: p.y + (r - hit.timeOfImpact) + 0.01, z: p.z }, true);
    }
  }

  /** 缠绕一根线 */
  addStrand(len: number) {
    this.strands.push(len);
    this.refreshSize();
  }

  /** 客户端和解时按权威总长度重建尺寸 */
  setYarnTotal(len: number) {
    this.strands.length = 0;
    this.strands.push(Math.max(0, len));
    this.refreshSize();
  }

  /** 客户端预测和解：恢复权威位置、速度与被抓状态 */
  resetState(pos: Vector3, vel: Vector3, held = false) {
    if (this.destroyed) return;
    this.body.setEnabled(true);
    if (held !== this.held) {
      this.held = held;
      this.body.setBodyType(held ? RAPIER.RigidBodyType.KinematicPositionBased : RAPIER.RigidBodyType.Dynamic, true);
    }
    this.body.setTranslation(pos, true);
    this.body.setLinvel(vel, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** 拿走最外层一根线 */
  takeOuterStrand(allowCore = true): number {
    if (this.strands.length === 0) return 0;
    if (!allowCore && this.strands.length <= 1) return 0;
    const v = this.strands.pop()!;
    this.refreshSize();
    return v;
  }

  /** 精确消耗一段毛线（保留最后一根核心线），返回实际消耗量 */
  spendYarn(len: number): number {
    let need = len;
    while (need > 1e-3 && this.strands.length > 1) {
      const i = this.strands.length - 1;
      const take = Math.min(this.strands[i], need);
      this.strands[i] -= take;
      need -= take;
      if (this.strands[i] <= 1e-3) this.strands.pop();
    }
    const spent = len - need;
    if (spent > 0) this.refreshSize();
    return spent;
  }

  /** 被猫按住 */
  beginHold() {
    if (this.held || this.destroyed) return;
    this.held = true;
    this.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
  }

  setHeldPosition(x: number, y: number, z: number) {
    if (!this.held) return;
    this.body.setNextKinematicTranslation({ x, y, z });
  }

  endHold(pushX: number, pushZ: number) {
    if (!this.held) return;
    this.held = false;
    this.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.body.setLinvel({ x: pushX, y: 2.4, z: pushZ }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  get isHeld(): boolean {
    return this.held;
  }

  /** 释放缠绕时原地旋转：不产生水平滚动 */
  spinInPlace() {
    if (this.held || this.destroyed) return;
    const v = this.body.linvel();
    this.body.setLinvel({ x: 0, y: v.y, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 7, z: 0 }, true);
  }

  /** 应用输入并更新物理 */
  update(dt: number, input: PlayerInput, speedScale = 1, airControl?: number) {
    if (this.held || this.destroyed) return;

    const v = this.body.linvel();
    const grounded = this.isGrounded();
    const maxS = maxSpeedOf(this.diameter) * speedScale;
    const speedSq = v.x * v.x + v.z * v.z;

    // 计算期望方向（世界空间）
    const sy = Math.sin(input.yaw);
    const cy = Math.cos(input.yaw);
    const wishX = -sy * input.moveY + cy * input.moveX;
    const wishZ = -cy * input.moveY - sy * input.moveX;
    const wishLen = Math.hypot(wishX, wishZ);

    if (wishLen > 1e-4) {
      const strength = Math.min(1, wishLen);
      let dx = (wishX / wishLen) * maxS * strength - v.x;
      let dz = (wishZ / wishLen) * maxS * strength - v.z;
      const d = Math.hypot(dx, dz);
      const airFactor = airControl ?? CONFIG.ball.airControl;
      const maxDv = CONFIG.ball.accel * (grounded ? 1 : airFactor) * dt;
      if (d > maxDv) {
        const k = maxDv / d;
        dx *= k;
        dz *= k;
      }
      this.body.setLinvel({ x: v.x + dx, y: v.y, z: v.z + dz }, true);
    } else if (grounded && speedSq > 4e-4) {
      const sp = Math.sqrt(speedSq);
      const k = Math.max(0, sp - 3.4 * dt) / sp;
      this.body.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
    }

    // 视觉滚动
    const nv = this.body.linvel();
    if (grounded && Math.hypot(nv.x, nv.z) > 0.02) {
      const r = this.radius;
      this.body.setAngvel({ x: nv.z / r, y: 0, z: -nv.x / r }, true);
    }
  }

  /** 是否贴地（滚动噪音与撞晕判定使用） */
  get grounded(): boolean {
    return this.isGrounded();
  }

  private isGrounded(): boolean {
    const p = this.body.translation();
    const ray = new RAPIER.Ray(p, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(
      ray,
      this.radius + 0.1,
      true,
      undefined,
      undefined,
      undefined,
      this.body,
    );
    return hit !== null;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.world.removeRigidBody(this.body);
  }
}
