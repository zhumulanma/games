import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, diameterFromYarn, maxSpeedOf } from '../config';
import { canvasToTexture } from '../platform/texture';

/** 程序化生成毛线纹理（斜向纤维 + 缠绕条纹） */
export function makeYarnTexture(color: THREE.Color): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = `#${color.getHexString()}`;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 220; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 24 + Math.random() * 70;
    ctx.strokeStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 2 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len * 0.55, y + len * 0.85);
    ctx.stroke();
  }

  for (let i = -size; i < size; i += 18) {
    ctx.strokeStyle = 'rgba(0,0,0,0.10)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
  }

  const tex = canvasToTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 露出线头时的散线模型：贴球、短小，颜色与玩家毛线一致 */
export function makeExposedThread(color: number): THREE.Group {
  const group = new THREE.Group();
  const tint = new THREE.Color(color);
  const mat = new THREE.MeshStandardMaterial({
    color: tint,
    emissive: tint.clone().multiplyScalar(0.45),
    emissiveIntensity: 0.7,
    roughness: 0.65,
  });
  mat.toneMapped = false;

  const curl = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.11, 0.04, 0.07),
    new THREE.Vector3(0.16, 0.09, 0.1),
    new THREE.Vector3(0.17, 0.13, 0.08),
    new THREE.Vector3(0.19, 0.11, 0.12),
  ]);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curl, 14, 0.012, 6, false), mat);
  tube.castShadow = true;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), mat);
  tip.position.copy(curl.getPoint(1));
  tube.add(tip);
  group.add(tube);

  group.visible = false;
  return group;
}

/** 毛线球：滚动物理 + 分层毛线（最外层可被抢走/断开） */
export class Ball {
  readonly body: RAPIER.RigidBody;
  readonly mesh: THREE.Mesh;
  readonly strands: number[] = Array.from(
    { length: CONFIG.ball.startStrands },
    () => CONFIG.ball.startYarn / CONFIG.ball.startStrands,
  );

  private collider: RAPIER.Collider;
  private _diameter = diameterFromYarn(CONFIG.ball.startYarn);
  private readonly spawn: THREE.Vector3;
  private readonly ring: THREE.Mesh;
  /** 露出线头时挂在球外的散线 */
  private readonly thread: THREE.Group;
  private ringT = 0;
  private exposedNow = false;
  private held = false;
  private destroyed = false;

  constructor(
    private readonly world: RAPIER.World,
    scene: THREE.Scene,
    spawn: THREE.Vector3,
    color: number,
  ) {
    this.spawn = spawn.clone();

    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setLinearDamping(CONFIG.ball.linearDamping)
        .setAngularDamping(0.25)
        .setCcdEnabled(true),
    );
    this.collider = this.buildCollider();

    const material = new THREE.MeshStandardMaterial({
      map: makeYarnTexture(new THREE.Color(color)),
      roughness: 0.95,
      metalness: 0.0,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), material);
    this.mesh.castShadow = true;
    this.mesh.scale.setScalar(this.radius);
    this.mesh.position.set(spawn.x, spawn.y, spawn.z);
    scene.add(this.mesh);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 1.0, 28),
      new THREE.MeshBasicMaterial({
        color: 0xff3355,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    scene.add(this.ring);

    // 露出一截散开的线头，开启时不随球旋转，带轻微摆动
    this.thread = makeExposedThread(color);
    scene.add(this.thread);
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
    this.mesh.scale.setScalar(r);

    // 变大时把球往上抬一点，避免直接卡进地面/家具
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

  /** 拿走最外层一根线，返回其长度（0 表示没有）。allowCore=false 时保留最后一根核心线 */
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

  /** 扣除指定长度毛线（允许扣到 0），返回实际扣除量 */
  takeYarn(len: number): number {
    let need = Math.max(0, len);
    while (need > 1e-3 && this.strands.length > 0) {
      const i = this.strands.length - 1;
      const take = Math.min(this.strands[i], need);
      this.strands[i] -= take;
      need -= take;
      if (this.strands[i] <= 1e-3) this.strands.pop();
    }
    const taken = Math.max(0, len) - need;
    if (taken > 0) this.refreshSize();
    return taken;
  }

  /** 调试用：直接把总长度设为某个值 */
  setYarnTotal(len: number) {
    this.strands.length = 0;
    this.strands.push(Math.max(0, len));
    this.refreshSize();
  }

  setExposed(v: boolean) {
    this.exposedNow = v && !this.destroyed;
    this.ring.visible = this.exposedNow;
    this.thread.visible = this.exposedNow;
  }

  setVisible(v: boolean) {
    this.mesh.visible = v;
    if (!v) {
      this.ring.visible = false;
      this.thread.visible = false;
    }
  }

  /** 被猫按住：切运动学，位置由猫控制 */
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

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.mesh.visible = false;
    this.ring.visible = false;
    this.thread.visible = false;
    this.world.removeRigidBody(this.body);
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

  /** 释放缠绕时原地旋转：不产生水平滚动 */
  spinInPlace() {
    if (this.held || this.destroyed) return;
    const v = this.body.linvel();
    this.body.setLinvel({ x: 0, y: v.y, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 7, z: 0 }, true);
  }

  /** wish: 世界空间水平单位向量（长度 0~1） */
  update(dt: number, wish: THREE.Vector3, scale = 1, airControl?: number) {
    if (this.held || this.destroyed) return;
    const v = this.body.linvel();
    const grounded = this.isGrounded();
    const maxS = maxSpeedOf(this.diameter) * scale;
    const speedSq = v.x * v.x + v.z * v.z;

    if (wish.lengthSq() > 1e-4) {
      let dx = wish.x * maxS - v.x;
      let dz = wish.z * maxS - v.z;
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

    const nv = this.body.linvel();
    if (grounded && Math.hypot(nv.x, nv.z) > 0.02) {
      const r = this.radius;
      this.body.setAngvel({ x: nv.z / r, y: 0, z: -nv.x / r }, true);
    }

    if (this.ring.visible) this.ringT += dt;
  }

  sync() {
    if (this.destroyed) return;
    const p = this.body.translation();
    this.mesh.position.set(p.x, p.y, p.z);
    const q = this.body.rotation();
    this.mesh.quaternion.set(q.x, q.y, q.z, q.w);

    if (this.ring.visible) {
      this.ring.position.set(p.x, 0.025, p.z);
      const s = this.radius * (1.55 + Math.sin(this.ringT * 9) * 0.12);
      this.ring.scale.setScalar(s);
    }

    if (this.exposedNow) {
      const r = this.radius;
      this.thread.position.set(p.x, p.y, p.z);
      this.thread.rotation.set(
        Math.sin(this.ringT * 2.4) * 0.18,
        this.ringT * 0.9,
        Math.cos(this.ringT * 2.1) * 0.22,
      );
      this.thread.scale.setScalar(Math.max(1, r / 0.15));
    }
  }

  get position(): THREE.Vector3 {
    const p = this.body.translation();
    return new THREE.Vector3(p.x, p.y, p.z);
  }

  get speed(): number {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.z);
  }

  /** 是否贴地（滚动噪音与撞晕只看贴地滚动） */
  get grounded(): boolean {
    return !this.destroyed && this.isGrounded();
  }

  reset() {
    this.strands.length = 0;
    for (let i = 0; i < CONFIG.ball.startStrands; i++) {
      this.strands.push(CONFIG.ball.startYarn / CONFIG.ball.startStrands);
    }
    this.refreshSize();
    this.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.body.setTranslation({ x: this.spawn.x, y: this.spawn.y, z: this.spawn.z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.held = false;
    this.setExposed(false);
  }
}
