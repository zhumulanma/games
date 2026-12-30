import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { SOLO, soloDiameterFromYarn, soloMaxSpeedOf } from '../config.solo';
import { canvasToTexture } from '../platform/texture';
import { YARN_PARTS } from '../assets/yarnMeshData';
import { getModelGeometry } from '../platform/meshData';

/** 程序化生成三股加捻毛线纹理：斜向股线明暗带 + 纤维丝与毛刺，沿 UV 的 u 方向为线股走向 */
export function makeYarnTexture(color: THREE.Color): THREE.Texture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const base = color.clone();
  const light = base.clone().lerp(new THREE.Color(0xffffff), 0.5);
  const dark = base.clone().multiplyScalar(0.46);
  const groove = base.clone().multiplyScalar(0.3);
  const rgb = (c: THREE.Color, a: number) =>
    `rgba(${(c.r * 255) | 0},${(c.g * 255) | 0},${(c.b * 255) | 0},${a})`;

  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, w, h);

  // 三股纱线加捻形成的斜向股线：暗槽 → 受光面 → 高光 → 回落，在 u 方向无缝重复
  const spacing = 13;
  for (let x = -h - spacing; x < w + h + spacing; x += spacing) {
    const grad = ctx.createLinearGradient(x, 0, x + spacing, 0);
    grad.addColorStop(0, rgb(groove, 0.62));
    grad.addColorStop(0.2, rgb(dark, 0.5));
    grad.addColorStop(0.5, rgb(light, 0.44));
    grad.addColorStop(0.72, rgb(light, 0.16));
    grad.addColorStop(1, rgb(groove, 0.62));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h, h);
    ctx.lineTo(x + h + spacing, h);
    ctx.lineTo(x + spacing, 0);
    ctx.closePath();
    ctx.fill();
  }

  // 沿捻向的细纤维丝（与股线平行，模拟羊毛纤维束）
  const rnd = (() => {
    let s = 0x9e3779b9;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();
  for (let i = 0; i < 900; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const len = 4 + rnd() * 10;
    const a = 0.06 + rnd() * 0.16;
    ctx.strokeStyle = rnd() < 0.55 ? rgb(light, a) : rgb(groove, a);
    ctx.lineWidth = 1;
    for (const dx of [-w, 0, w]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.lineTo(x + dx + len, y + len);
      ctx.stroke();
    }
  }

  // 翘起的短毛刺
  for (let i = 0; i < 260; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const a = 0.08 + rnd() * 0.14;
    ctx.strokeStyle = rgb(light, a);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 5, y + (rnd() - 0.5) * 5);
    ctx.stroke();
  }

  const tex = canvasToTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 用 Blender 导出的缠绕毛线几何体生成毛线球（几何体在实例间共享） */
export function createYarnBallMesh(color: THREE.Color): THREE.Group {
  const group = new THREE.Group();
  const tex = makeYarnTexture(color);
  const mainMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
  const coreMat = new THREE.MeshStandardMaterial({
    map: tex,
    color: color.clone().multiplyScalar(0.52),
    roughness: 0.98,
    metalness: 0,
  });
  for (const part of YARN_PARTS) {
    if (part.joint !== 'ball') continue;
    const mesh = new THREE.Mesh(getModelGeometry(part), part.material === 'yarn_core' ? coreMat : mainMat);
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

/** 露出线头时的散线模型：贴球、短小，颜色与玩家毛线一致 */
export function makeExposedThread(color: number): THREE.Group {
  const group = new THREE.Group();
  const tint = new THREE.Color(color);
  const mat = new THREE.MeshStandardMaterial({
    map: makeYarnTexture(tint),
    color: tint.clone().lerp(new THREE.Color(0xffffff), 0.25),
    emissive: tint.clone().multiplyScalar(0.45),
    emissiveIntensity: 0.7,
    roughness: 0.65,
  });
  mat.toneMapped = false;

  for (const part of YARN_PARTS) {
    if (part.joint !== 'thread') continue;
    const mesh = new THREE.Mesh(getModelGeometry(part), mat);
    mesh.scale.setScalar(0.15);
    mesh.castShadow = true;
    group.add(mesh);
  }

  group.visible = false;
  return group;
}

/** 毛线球：滚动物理 + 分层毛线（最外层可被抢走/断开） */
export class Ball {
  readonly body: RAPIER.RigidBody;
  readonly mesh: THREE.Group;
  readonly strands: number[] = Array.from(
    { length: SOLO.ball.startStrands },
    () => SOLO.ball.startYarn / SOLO.ball.startStrands,
  );

  private collider: RAPIER.Collider;
  private _diameter = soloDiameterFromYarn(SOLO.ball.startYarn);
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
        .setLinearDamping(SOLO.ball.linearDamping)
        .setAngularDamping(0.25)
        .setCcdEnabled(true),
    );
    this.collider = this.buildCollider();

    this.mesh = createYarnBallMesh(new THREE.Color(color));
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
    const d = soloDiameterFromYarn(this.yarn);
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
    const maxS = soloMaxSpeedOf(this.diameter) * scale;
    const speedSq = v.x * v.x + v.z * v.z;

    if (wish.lengthSq() > 1e-4) {
      let dx = wish.x * maxS - v.x;
      let dz = wish.z * maxS - v.z;
      const d = Math.hypot(dx, dz);
      const airFactor = airControl ?? SOLO.ball.airControl;
      const maxDv = SOLO.ball.accel * (grounded ? 1 : airFactor) * dt;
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
    for (let i = 0; i < SOLO.ball.startStrands; i++) {
      this.strands.push(SOLO.ball.startYarn / SOLO.ball.startStrands);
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
