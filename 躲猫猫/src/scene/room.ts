import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../config';

export interface Knockable {
  body: RAPIER.RigidBody;
  armed: boolean;
  pos: THREE.Vector3;
  mesh: THREE.Mesh;
}

const { width: W, depth: D, wallHeight: H } = CONFIG.world;

/** 场景搭建：18×14 m 房间 + 家具 + 三条上高路线 + 多处夹缝 */
export class Room {
  readonly group = new THREE.Group();
  readonly knockables: Knockable[] = [];
  /** 玩家出生点（互不遮挡） */
  readonly spawnPoints = [
    new THREE.Vector3(2.4, 0.32, 3.2),
    new THREE.Vector3(15.6, 0.32, 2.6),
    new THREE.Vector3(3.0, 0.32, 11.6),
    new THREE.Vector3(16.6, 0.32, 12.6),
    new THREE.Vector3(9.0, 0.32, 5.6),
    new THREE.Vector3(9.0, 0.32, 13.2),
  ];

  private readonly blocked: { x0: number; z0: number; x1: number; z1: number }[] = [];
  /** 猫不能走的区域：家具 + 斜坡 + 拖把底座 */
  private readonly catBlocked: { x0: number; z0: number; x1: number; z1: number }[] = [];
  /** 可站立的家具顶面（沙发座、桌面、木箱等） */
  private readonly platforms: {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    top: number;
    /** 平台底面高度，用于判断球能不能从下面钻过去 */
    bottom: number;
  }[] = [];
  private readonly mats = new Map<string, THREE.MeshStandardMaterial>();

  constructor(
    private readonly world: RAPIER.World,
    scene: THREE.Scene,
  ) {
    scene.add(this.group);
    this.build();
  }

  private material(color: number, roughness = 0.92): THREE.MeshStandardMaterial {
    const key = `${color}-${roughness}`;
    const hit = this.mats.get(key);
    if (hit) return hit;
    const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
    this.mats.set(key, mat);
    return mat;
  }

  private fixedBody(x: number, y: number, z: number, q?: THREE.Quaternion): RAPIER.RigidBody {
    const desc = RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z);
    if (q) desc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    return this.world.createRigidBody(desc);
  }

  /** 轴对齐方块：同时建 Mesh 与碰撞体 */
  private box(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    q?: THREE.Quaternion,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), this.material(color));
    mesh.position.set(cx, cy, cz);
    if (q) mesh.quaternion.copy(q);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const body = this.fixedBody(cx, cy, cz, q);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setFriction(0.85).setRestitution(0.02),
      body,
    );
    if (sy > 0.25) {
      const b = { x0: cx - sx / 2, z0: cz - sz / 2, x1: cx + sx / 2, z1: cz + sz / 2 };
      this.blocked.push(b);
      this.catBlocked.push(b);
    }
    this.registerPlatform(cx, cy, cz, sx, sy, sz);
    return mesh;
  }

  /** 顶面足够大且高度可跳跃的方块，视为猫与玩家都能站的平台 */
  private registerPlatform(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) {
    const top = cy + sy / 2;
    if (sy < 0.05 || top < 0.3 || top > 1.5) return;
    if (Math.min(sx, sz) < 0.35) return;
    this.platforms.push({
      x0: cx - sx / 2,
      z0: cz - sz / 2,
      x1: cx + sx / 2,
      z1: cz + sz / 2,
      top,
      bottom: Math.max(0, cy - sy / 2),
    });
  }

  /** 某点脚下最近的平台顶面高度，地板为 0 */
  groundHeightAt(x: number, z: number): number {
    let h = 0;
    for (const p of this.platforms) {
      if (x >= p.x0 - 0.03 && x <= p.x1 + 0.03 && z >= p.z0 - 0.03 && z <= p.z1 + 0.03 && p.top > h) h = p.top;
    }
    return h;
  }

  /** 某点头顶最近的平台底面高度；上方没有遮挡时返回 Infinity */
  headroomAt(x: number, z: number): number {
    let h = Infinity;
    for (const p of this.platforms) {
      if (x >= p.x0 - 0.03 && x <= p.x1 + 0.03 && z >= p.z0 - 0.03 && z <= p.z1 + 0.03) {
        h = Math.min(h, p.bottom);
      }
    }
    return h;
  }

  /** 在某块家具顶面随机取一个可放置点 */
  spawnPointOnPlatform(margin = 0.15): { x: number; z: number; y: number } | null {
    if (this.platforms.length === 0) return null;
    for (let tries = 0; tries < 24; tries++) {
      const p = this.platforms[Math.floor(Math.random() * this.platforms.length)];
      const mx = Math.max(0, Math.min(margin, (p.x1 - p.x0) / 2 - 0.02));
      const mz = Math.max(0, Math.min(margin, (p.z1 - p.z0) / 2 - 0.02));
      const x = p.x0 + mx + Math.random() * (p.x1 - p.x0 - 2 * mx);
      const z = p.z0 + mz + Math.random() * (p.z1 - p.z0 - 2 * mz);
      const top = this.groundHeightAt(x, z);
      if (top >= 0.3) return { x, z, y: top };
    }
    return null;
  }

  /** 某点所在的最高平台（用于猫攀爬落点） */
  platformAt(x: number, z: number): { x0: number; z0: number; x1: number; z1: number; top: number } | null {
    let best: { x0: number; z0: number; x1: number; z1: number; top: number } | null = null;
    for (const p of this.platforms) {
      if (x < p.x0 - 0.05 || x > p.x1 + 0.05 || z < p.z0 - 0.05 || z > p.z1 + 0.05) continue;
      if (!best || p.top > best.top) best = p;
    }
    return best;
  }

  /** 该点是否可放置毛线 */
  isFree(x: number, z: number, r = 0.4): boolean {
    if (x < 0.55 || x > W - 0.55 || z < 0.55 || z > D - 0.55) return false;
    for (const b of this.blocked) {
      if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return false;
    }
    return true;
  }

  /** 猫能否站在该点（家具、斜坡、拖把都算障碍） */
  isFreeForCat(x: number, z: number, r = 0.31): boolean {
    if (x < 0.55 || x > W - 0.55 || z < 0.55 || z > D - 0.55) return false;
    for (const b of this.catBlocked) {
      if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return false;
    }
    return true;
  }

  /** 球心在 (x,z)、半径 r 时是否与静态家具分离（允许 0.02 m 接触容差） */
  ballFits(x: number, z: number, r: number): boolean {
    const tol = 0.02;
    if (x < r - tol || x > W - r + tol || z < r - tol || z > D - r + tol) return false;
    for (const b of this.blocked) {
      if (x > b.x0 - r + tol && x < b.x1 + r - tol && z > b.z0 - r + tol && z < b.z1 + r - tol) {
        return false;
      }
    }
    return true;
  }

  /** 就近寻找能容纳整颗球的空地（用于卡住自救）；会避开净高不足的桌底 */
  findFreeSpot(x: number, z: number, r: number, maxDist = 4): { x: number; z: number } | null {
    if (this.fitsUnderCeiling(x, z, r + 0.05)) return { x, z };
    const step = 0.25;
    for (let d = step; d <= maxDist; d += step) {
      const n = Math.max(8, Math.ceil((d * Math.PI * 2) / step));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const px = x + Math.cos(a) * d;
        const pz = z + Math.sin(a) * d;
        if (this.fitsUnderCeiling(px, pz, r + 0.05)) return { x: px, z: pz };
      }
    }
    return null;
  }

  /** 球心贴地时，该位置既要不撞家具，也要有足够净高 */
  private fitsUnderCeiling(x: number, z: number, r: number): boolean {
    if (!this.ballFits(x, z, r)) return false;
    return this.headroomAt(x, z) >= r * 2 + 0.03;
  }

  /**
   * 斜坡：从地面 (lowX, 0, lowZ) 沿 dir 方向升到 height 高度。
   * 木板长轴沿行走方向，厚度 0.08。
   */
  private ramp(
    lowX: number,
    lowZ: number,
    dirX: number,
    dirZ: number,
    angleDeg: number,
    height: number,
    boardWidth: number,
    color: number,
  ) {
    const theta = (angleDeg * Math.PI) / 180;
    const len = height / Math.sin(theta);
    const dir = new THREE.Vector3(dirX, 0, dirZ).normalize();

    const qYaw = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      Math.atan2(-dir.z, dir.x),
    );
    const qTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), theta);
    const q = qYaw.multiply(qTilt);

    const half = len / 2;
    const cx = lowX + dir.x * half * Math.cos(theta);
    const cz = lowZ + dir.z * half * Math.cos(theta);
    const cy = half * Math.sin(theta) + 0.03;

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, boardWidth), this.material(color));
    mesh.position.set(cx, cy, cz);
    mesh.quaternion.copy(q);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const body = this.fixedBody(cx, cy, cz, q);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(len / 2, 0.04, boardWidth / 2)
        .setFriction(0.95)
        .setRestitution(0.0),
      body,
    );

    // 斜坡占地对猫的寻路来说不可通行（玩家仍可滚上去）
    const a = (len * Math.cos(theta)) / 2;
    const b = boardWidth / 2;
    const hx = Math.abs(dir.x) * a + Math.abs(dir.z) * b;
    const hz = Math.abs(dir.z) * a + Math.abs(dir.x) * b;
    this.catBlocked.push({ x0: cx - hx, z0: cz - hz, x1: cx + hx, z1: cz + hz });
  }

  private build() {
    // ---------- 地面 ----------
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(W, 0.4, D),
      this.material(0xb08a63, 1),
    );
    floor.position.set(W / 2, -0.2, D / 2);
    floor.receiveShadow = true;
    this.group.add(floor);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(W / 2, 0.2, D / 2).setFriction(1.0),
      this.fixedBody(W / 2, -0.2, D / 2),
    );

    // ---------- 四面墙 ----------
    const wallColor = 0xe3dccf;
    this.box(W / 2, H / 2, -0.1, W + 0.4, H, 0.2, wallColor);
    this.box(W / 2, H / 2, D + 0.1, W + 0.4, H, 0.2, wallColor);
    this.box(-0.1, H / 2, D / 2, 0.2, H, D + 0.4, wallColor);
    this.box(W + 0.1, H / 2, D / 2, 0.2, H, D + 0.4, wallColor);

    // ---------- 沙发 A：靠背朝 +z，座面顶 0.90 m ----------
    this.sofa(4.0, 8.6, 1);
    // ---------- 沙发 B：靠背朝 -z ----------
    this.sofa(14.2, 4.0, -1);

    // ---------- 长桌：桌面上表面 0.79 m ----------
    this.table(9.6, 11.6);

    // ---------- 书架（贴西墙，留出 0.6 m 夹缝走廊，猫进不去）----------
    this.box(0.85, 1.0, 6.6, 0.5, 2.0, 2.4, 0x6b4a33);
    // ---------- 书架（贴北墙）----------
    this.box(15.0, 1.0, 13.55, 2.0, 2.0, 0.45, 0x6b4a33);
    // ---------- 中部双书架，中间留 0.6 m 窄缝，猫进不去 ----------
    this.box(11.2, 1.0, 8.0, 0.5, 2.0, 2.4, 0x6b4a33);
    this.box(12.3, 1.0, 8.0, 0.5, 2.0, 2.4, 0x6b4a33);

    // ---------- 木箱 ----------
    this.crate(6.6, 2.2, 0.35);
    this.crate(7.35, 2.2, 0.35);
    this.crate(13.6, 11.4, 0.35);
    this.crate(14.85, 11.4, 0.35);
    this.crate(16.2, 6.6, 0.35);
    this.crate(16.2, 6.6, 1.05);

    // ---------- 椅子 ----------
    this.chair(5.6, 2.8, 1);
    this.chair(16.0, 9.8, -1);

    // ---------- 茶几：桌底可钻，猫进不去 ----------
    this.coffeeTable(9.2, 3.6);

    // ---------- 上高路线 1：坡板 → 沙发 A（顶端落在沙发右缘 x=5.2）----------
    this.ramp(6.76, 8.6, -1, 0, 30, 0.9, 0.9, 0x8d6742);
    // ---------- 上高路线 2：坡板 → 桌面（顶端落在桌左缘 x=8.6）----------
    this.ramp(7.23, 11.6, 1, 0, 30, 0.79, 0.9, 0x8d6742);
    // ---------- 上高路线 3：靠墙立着的拖把（撞倒后成斜坡）----------
    this.mop();
  }

  private sofa(cx: number, cz: number, backZ: 1 | -1) {
    const seatY = 0.45 + 0.225;
    this.box(cx, seatY, cz, 2.4, 0.45, 1.0, 0x4a6b8a);
    this.box(cx, 0.725, cz + backZ * 0.41, 2.4, 0.55, 0.18, 0x3d5872);
    for (const dx of [-1.02, 1.02]) {
      for (const dz of [-0.36, 0.36]) {
        this.box(cx + dx, 0.225, cz + dz, 0.12, 0.45, 0.12, 0x5c3d24);
      }
    }
  }

  private table(cx: number, cz: number) {
    this.box(cx, 0.75, cz, 2.0, 0.08, 1.0, 0x9a6f45);
    // 猫的体型钻不过桌底，整块桌面占地都算障碍
    this.catBlocked.push({ x0: cx - 1, z0: cz - 0.5, x1: cx + 1, z1: cz + 0.5 });
    for (const dx of [-0.9, 0.9]) {
      for (const dz of [-0.4, 0.4]) {
        this.box(cx + dx, 0.355, cz + dz, 0.1, 0.71, 0.1, 0x7a5334);
      }
    }
  }

  private crate(cx: number, cz: number, cy: number) {
    this.box(cx, cy, cz, 0.7, 0.7, 0.7, 0xb4854f);
    // 十字加固条，视觉用（无碰撞）
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.08, 0.72), this.material(0x8c6338));
    bar.position.set(cx, cy, cz);
    this.group.add(bar);
  }

  /** 低矮茶几：顶面 0.60 m，桌底 0.52 m 净高，小球可以钻进去躲猫 */
  private coffeeTable(cx: number, cz: number) {
    this.box(cx, 0.56, cz, 1.5, 0.08, 0.9, 0x9a6f45);
    // 猫的体型钻不过桌底，整块占地都算障碍
    this.catBlocked.push({ x0: cx - 0.75, z0: cz - 0.45, x1: cx + 0.75, z1: cz + 0.45 });
    for (const dx of [-0.65, 0.65]) {
      for (const dz of [-0.35, 0.35]) {
        this.box(cx + dx, 0.25, cz + dz, 0.08, 0.5, 0.08, 0x7a5334);
      }
    }
  }

  private chair(cx: number, cz: number, backZ: 1 | -1) {
    this.box(cx, 0.45, cz, 0.52, 0.08, 0.52, 0x8a5a3b);
    this.box(cx, 0.78, cz + backZ * 0.22, 0.52, 0.55, 0.07, 0x8a5a3b);
    for (const dx of [-0.21, 0.21]) {
      for (const dz of [-0.21, 0.21]) {
        this.box(cx + dx, 0.225, cz + dz, 0.06, 0.45, 0.06, 0x6d452c);
      }
    }
  }

  /** 靠东墙竖放的拖把：静止，被高速撞击后才倒下成为斜坡 */
  private mop() {
    const height = 2.3;
    const lean = -0.22;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), lean);
    const cx = 17.48;
    const cy = 1.05;
    const cz = 6.0;

    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, height, 12),
      this.material(0x2f2f33, 0.6),
    );
    mesh.position.set(cx, cy, cz);
    mesh.quaternion.copy(q);
    mesh.castShadow = true;
    this.group.add(mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.fixed()
      .setTranslation(cx, cy, cz)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    const body = this.world.createRigidBody(bodyDesc);
    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(height / 2, 0.055).setFriction(0.7).setRestitution(0.05).setDensity(260),
      body,
    );
    this.knockables.push({ body, armed: true, pos: new THREE.Vector3(cx, cy, cz), mesh });
    // 拖把底座占地，让猫绕开而不是撞上去
    this.catBlocked.push({ x0: cx - 0.12, z0: cz - 0.12, x1: cx + 0.12, z1: cz + 0.12 });
  }

  /** 撞倒拖把：变成动态刚体并朝撞击方向倒下 */
  knockDown(impactDir: THREE.Vector3) {
    for (const k of this.knockables) {
      if (!k.armed) continue;
      k.armed = false;
      k.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      // 给一个绕底部翻倒的角速度，看起来像被撞歪后倒地
      k.body.setAngvel({ x: impactDir.z * 2.2, y: 0, z: -impactDir.x * 2.2 }, true);
      k.body.applyImpulse({ x: impactDir.x * 1.2, y: 0.4, z: impactDir.z * 1.2 }, true);
    }
  }

  /** 让倒下的拖把网格跟随刚体 */
  syncKnockables() {
    for (const k of this.knockables) {
      if (k.armed) continue;
      const t = k.body.translation();
      const r = k.body.rotation();
      k.mesh.position.set(t.x, t.y, t.z);
      k.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }
}
