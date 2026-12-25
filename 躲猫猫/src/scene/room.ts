import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../config';
import { SOLO } from '../config.solo';
import { ANCHORS, type AnchorDef } from '../shared/anchors';
import { BRIDGES, NEW_FURNITURE, RAMPS, type FurnitureDef } from '../shared/sceneLayout';
import { tierForTop, weightedPickPlatform, type StaticPlatform } from '../shared/surfaces';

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

  /** 猫窝休息点（与玩家出生点错开，均在空地） */
  readonly catRestSpots: THREE.Vector3[] = [
    new THREE.Vector3(15.6, 0, 2.6),
    new THREE.Vector3(3.0, 0, 11.6),
    new THREE.Vector3(16.6, 0, 12.6),
  ];

  private readonly blocked: { x0: number; z0: number; x1: number; z1: number }[] = [];
  /** 猫不能走的区域：家具 + 斜坡 + 拖把底座 */
  private readonly catBlocked: { x0: number; z0: number; x1: number; z1: number }[] = [];
  /** 可站立的家具顶面（沙发座、桌面、木箱、高柜、木板桥等） */
  private readonly platforms: StaticPlatform[] = [];
  private nextPlatformId = 1;
  private readonly mats = new Map<string, THREE.MeshStandardMaterial>();
  /** 四面墙独立材质：玩家贴墙时淡出相机外侧的墙，避免遮挡视线 */
  private readonly walls: {
    mesh: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
    side: 'north' | 'south' | 'west' | 'east';
  }[] = [];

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
    opts?: { yarnAllowed?: boolean },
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
    this.registerPlatform(cx, cy, cz, sx, sy, sz, opts);
    return mesh;
  }

  /** 顶面足够大且高度可跳跃的方块，视为猫与玩家都能站的平台 */
  private registerPlatform(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    opts?: { yarnAllowed?: boolean },
  ) {
    const top = cy + sy / 2;
    if (sy < 0.05 || top < 0.3 || top > CONFIG.world.maxSurfaceHeight) return;
    if (Math.min(sx, sz) < 0.35) return;
    this.platforms.push({
      id: this.nextPlatformId++,
      x0: cx - sx / 2,
      z0: cz - sz / 2,
      x1: cx + sx / 2,
      z1: cz + sz / 2,
      top,
      bottom: Math.max(0, cy - sy / 2),
      tier: tierForTop(top),
      yarnAllowed: opts?.yarnAllowed ?? true,
    });
  }

  /** 供猫的表面图寻路使用 */
  getPlatforms(): readonly StaticPlatform[] {
    return this.platforms;
  }

  /** 某点上方最高的平台顶面高度，地板为 0（用于毛线/ Furniture 顶面查询） */
  groundHeightAt(x: number, z: number): number {
    let h = 0;
    for (const p of this.platforms) {
      if (x >= p.x0 - 0.03 && x <= p.x1 + 0.03 && z >= p.z0 - 0.03 && z <= p.z1 + 0.03 && p.top > h) h = p.top;
    }
    return h;
  }

  /**
   * 高度感知的支撑面高度：只接受不高于脚下太多（用于小台阶容差）的台面。
   * 从木板桥下方经过时不会把角色直接抬到桥面。
   */
  supportHeightAt(x: number, z: number, fromY: number): number {
    let h = 0;
    for (const p of this.platforms) {
      if (x < p.x0 - 0.03 || x > p.x1 + 0.03 || z < p.z0 - 0.03 || z > p.z1 + 0.03) continue;
      if (p.top > fromY + 0.15) continue;
      if (p.top > h) h = p.top;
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

  /** 某个高度之上最近的障碍底面（用于猫跳跃落点的头顶净空检查） */
  overheadBottomAt(x: number, z: number, fromY: number): number {
    let h = Infinity;
    for (const p of this.platforms) {
      if (x < p.x0 - 0.03 || x > p.x1 + 0.03 || z < p.z0 - 0.03 || z > p.z1 + 0.03) continue;
      if (p.bottom > fromY + 0.05) h = Math.min(h, p.bottom);
    }
    return h;
  }

  /** 按平台层级加权取一个可放置毛线的点 */
  spawnPointOnPlatform(margin = 0.15): { x: number; z: number; y: number } | null {
    const pool = this.platforms.filter((p) => p.yarnAllowed && p.top >= 0.3);
    if (pool.length === 0) return null;
    for (let tries = 0; tries < 24; tries++) {
      const p = weightedPickPlatform(pool, CONFIG.yarn.platformWeights);
      if (!p) return null;
      const mx = Math.max(0, Math.min(margin, (p.x1 - p.x0) / 2 - 0.02));
      const mz = Math.max(0, Math.min(margin, (p.z1 - p.z0) / 2 - 0.02));
      const x = p.x0 + mx + Math.random() * (p.x1 - p.x0 - 2 * mx);
      const z = p.z0 + mz + Math.random() * (p.z1 - p.z0 - 2 * mz);
      const top = this.groundHeightAt(x, z);
      if (top >= 0.3) return { x, z, y: top };
    }
    return null;
  }

  /** 某点所在的最高平台 */
  platformAt(x: number, z: number): StaticPlatform | null {
    let best: StaticPlatform | null = null;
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
   * 斜坡：从 (lowX, lowY, lowZ) 沿 dir 方向升到 high = lowY + height。
   * 木板顶面与两端台面齐平，厚度 0.08。
   */
  private ramp(
    lowX: number,
    lowY: number,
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
    const run = height / Math.tan(theta);
    const thickness = 0.08;
    const halfT = thickness / 2;
    const dir = new THREE.Vector3(dirX, 0, dirZ).normalize();

    const qYaw = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      Math.atan2(-dir.z, dir.x),
    );
    const qTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), theta);
    const q = qYaw.multiply(qTilt);

    // 让木板上表面正好穿过 low → high 连线
    const cx = lowX + dir.x * (run / 2 + Math.sin(theta) * halfT);
    const cz = lowZ + dir.z * (run / 2 + Math.sin(theta) * halfT);
    const cy = lowY + height / 2 - Math.cos(theta) * halfT;

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, thickness, boardWidth), this.material(color));
    mesh.position.set(cx, cy, cz);
    mesh.quaternion.copy(q);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const body = this.fixedBody(cx, cy, cz, q);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(len / 2, halfT, boardWidth / 2)
        .setFriction(0.95)
        .setRestitution(0.0),
      body,
    );

    // 斜坡占地对猫的地面寻路来说不可通行（猫通过跳跃越过；玩家可滚上去）
    const footX = lowX + dir.x * (run / 2);
    const footZ = lowZ + dir.z * (run / 2);
    const a = run / 2;
    const b = boardWidth / 2;
    const hx = Math.abs(dir.x) * a + Math.abs(dir.z) * b;
    const hz = Math.abs(dir.z) * a + Math.abs(dir.x) * b;
    this.catBlocked.push({ x0: footX - hx, z0: footZ - hz, x1: footX + hx, z1: footZ + hz });
  }

  /** 新增垂直场景：中台抽屉柜、高台高柜、水平木板桥与斜木板 */
  private buildVerticalLayout() {
    for (const f of NEW_FURNITURE) {
      this.box(f.x, f.h / 2, f.z, f.w, f.h, f.d, f.color);
      this.addFurnitureDetails(f);
    }
    for (const b of BRIDGES) {
      this.box(b.x, b.top - 0.04, b.z, b.sx, 0.08, b.sz, b.color, undefined, {
        yarnAllowed: b.yarnAllowed,
      });
    }
    for (const r of RAMPS) {
      this.ramp(r.lowX, r.lowY, r.lowZ, r.dirX, r.dirZ, r.angleDeg, r.height, r.width, r.color);
    }
  }

  /** 家具外观细节（无碰撞，仅作主体碰撞之外的装饰） */
  private addFurnitureDetails(f: FurnitureDef) {
    const trim = this.material(f.trim, 0.85);
    const handle = this.material(0x3c3a37, 0.4);
    const alongZ = f.facing === 'east' || f.facing === 'west';
    const tangent = (alongZ ? f.d : f.w) - 0.14;

    const panel = (along: number, y: number, len: number, height: number, mat: THREE.Material, out = 0.03) => {
      let mesh: THREE.Mesh;
      if (alongZ) {
        const sign = f.facing === 'east' ? 1 : -1;
        mesh = new THREE.Mesh(new THREE.BoxGeometry(out, height, len), mat);
        mesh.position.set(f.x + sign * (f.w / 2 + out / 2 - 0.004), y, f.z + along);
      } else {
        const sign = f.facing === 'south' ? 1 : -1;
        mesh = new THREE.Mesh(new THREE.BoxGeometry(len, height, out), mat);
        mesh.position.set(f.x + along, y, f.z + sign * (f.d / 2 + out / 2 - 0.004));
      }
      mesh.castShadow = true;
      this.group.add(mesh);
    };

    if (f.kind === 'drawer') {
      // 两层抽屉面板 + 拉手
      for (const y of [f.h * 0.32, f.h * 0.7]) {
        panel(0, y, tangent, f.h * 0.27, trim, 0.025);
        panel(0, y, 0.16, 0.05, handle, 0.06);
      }
      return;
    }

    // 高柜：双开门 + 竖向拉手 + 顶部装饰线
    const doorW = (tangent - 0.05) / 2;
    for (const side of [-1, 1]) {
      const along = side * (doorW / 2 + 0.012);
      panel(along, f.h * 0.5, doorW, f.h * 0.78, trim, 0.025);
      panel(along - side * (doorW / 2 - 0.06), f.h * 0.52, 0.035, 0.2, handle, 0.055);
    }
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(f.w + 0.04, 0.06, f.d + 0.04), trim);
    cornice.position.set(f.x, f.h - 0.03, f.z);
    cornice.castShadow = true;
    this.group.add(cornice);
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
    this.addWall(W / 2, H / 2, -0.1, W + 0.4, H, 0.2, wallColor, 'north');
    this.addWall(W / 2, H / 2, D + 0.1, W + 0.4, H, 0.2, wallColor, 'south');
    this.addWall(-0.1, H / 2, D / 2, 0.2, H, D + 0.4, wallColor, 'west');
    this.addWall(W + 0.1, H / 2, D / 2, 0.2, H, D + 0.4, wallColor, 'east');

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
    this.ramp(6.76, 0, 8.6, -1, 0, 30, 0.9, 0.9, 0x8d6742);
    // ---------- 上高路线 2：坡板 → 桌面（顶端落在桌左缘 x=8.6）----------
    this.ramp(7.23, 0, 11.6, 1, 0, 30, 0.79, 0.9, 0x8d6742);
    // ---------- 上高路线 3：靠墙立着的拖把（撞倒后成斜坡）----------
    this.mop();

    // ---------- 垂直场景：抽屉柜、高柜、木板桥与家具间斜板 ----------
    this.buildVerticalLayout();

    // ---------- 可缠绕挂点：壁灯、高位挂钩 ----------
    this.buildAnchors();

    // ---------- 猫窝垫子（仅视觉，不阻挡滚动） ----------
    this.buildRestSpots();
  }

  private addWall(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    side: 'north' | 'south' | 'west' | 'east',
  ) {
    const mesh = this.box(cx, cy, cz, sx, sy, sz, color);
    const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
    mat.transparent = true;
    mat.opacity = 1;
    mesh.material = mat;
    this.walls.push({ mesh, mat, side });
  }

  /**
   * 根据相机位置更新四面墙的显示：镜头贴近或越过某面墙时让该墙淡出/隐藏，
   * 这样玩家站在墙边时，镜头可以退到墙外继续观察房间和远处的猫。
   */
  updateWallCutaway(camX: number, camZ: number, dt: number) {
    const margin = SOLO.radar.wallCutawayMargin;
    const nearOpacity = 0.28;
    const k = dt > 0 ? 1 - Math.exp(-dt * 14) : 1;
    for (const wall of this.walls) {
      let target = 1;
      if (wall.side === 'north') {
        target = camZ < -0.05 ? 0 : camZ < margin ? nearOpacity : 1;
      } else if (wall.side === 'south') {
        target = camZ > D + 0.05 ? 0 : camZ > D - margin ? nearOpacity : 1;
      } else if (wall.side === 'west') {
        target = camX < -0.05 ? 0 : camX < margin ? nearOpacity : 1;
      } else {
        target = camX > W + 0.05 ? 0 : camX > W - margin ? nearOpacity : 1;
      }
      wall.mat.opacity += (target - wall.mat.opacity) * k;
      if (wall.mat.opacity < 0.02) {
        wall.mat.opacity = 0;
        wall.mesh.visible = false;
      } else {
        wall.mesh.visible = true;
      }
      wall.mesh.castShadow = wall.mat.opacity > 0.45;
    }
  }

  /** 回到菜单等场景时恢复四面墙 */
  resetWallCutaway() {
    for (const wall of this.walls) {
      wall.mat.opacity = 1;
      wall.mesh.visible = true;
      wall.mesh.castShadow = true;
    }
  }

  private buildRestSpots() {
    const colors = [0x7a5a8e, 0x4f7f8a, 0x9a6a4a];
    this.catRestSpots.forEach((spot, i) => {
      const mat = new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.95 });
      const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.055, 22), mat);
      cushion.position.set(spot.x, 0.03, spot.z);
      cushion.receiveShadow = true;
      cushion.castShadow = true;
      this.group.add(cushion);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.055, 8, 24), mat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(spot.x, 0.075, spot.z);
      rim.castShadow = true;
      this.group.add(rim);
    });
  }

  private buildAnchors() {
    const metal = new THREE.MeshStandardMaterial({
      color: 0x5d5a55,
      roughness: 0.38,
      metalness: 0.75,
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x3c3a37,
      roughness: 0.45,
      metalness: 0.65,
    });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff1c2,
      emissive: 0xffd98a,
      emissiveIntensity: 1.4,
      roughness: 0.35,
    });
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0x4c5a66,
      roughness: 0.55,
      metalness: 0.35,
    });

    for (const a of ANCHORS) {
      this.buildAnchor(a, metal, darkMetal, bulbMat, shadeMat);
    }
  }

  private buildAnchor(
    a: AnchorDef,
    metal: THREE.Material,
    darkMetal: THREE.Material,
    bulbMat: THREE.Material,
    shadeMat: THREE.Material,
  ) {
    const mount = new THREE.Vector3(a.mx, a.my, a.mz);
    const tip = new THREE.Vector3(a.x, a.y, a.z);
    const dir = tip.clone().sub(mount);
    const len = dir.length();
    if (len < 1e-4) return;
    const unit = dir.clone().normalize();

    // 安装面与朝向
    const horizontal = new THREE.Vector3(unit.x, 0, unit.z);
    if (horizontal.lengthSq() < 1e-4) horizontal.set(0, 0, 1);
    horizontal.normalize();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.035), metal);
    plate.position.copy(mount).addScaledVector(horizontal, 0.018);
    plate.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), horizontal);
    plate.castShadow = true;
    this.group.add(plate);

    if (a.kind === 'wallLamp') {
      // 连杆
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, len, 10), darkMetal);
      arm.position.copy(mount).addScaledVector(dir, 0.5);
      arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
      arm.castShadow = true;
      this.group.add(arm);

      // 灯罩与灯泡
      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.16, 0.18, 16, 1, true),
        shadeMat,
      );
      shade.position.copy(tip).add(new THREE.Vector3(0, 0.1, 0));
      shade.castShadow = true;
      this.group.add(shade);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), bulbMat);
      bulb.position.copy(tip).add(new THREE.Vector3(0, 0.05, 0));
      this.group.add(bulb);

      // 绑线环（挂点位置）
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 16), metal);
      ring.position.copy(tip);
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), horizontal);
      ring.castShadow = true;
      this.group.add(ring);
      return;
    }

    if (a.kind === 'hook') {
      const curve = new THREE.CatmullRomCurve3([
        mount.clone().addScaledVector(horizontal, 0.02),
        mount.clone().addScaledVector(unit, len * 0.55),
        tip.clone(),
        tip.clone().add(new THREE.Vector3(0, -0.055, 0)).addScaledVector(horizontal, 0.025),
      ]);
      const hook = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.014, 6, false), metal);
      hook.castShadow = true;
      this.group.add(hook);
      return;
    }

    // 钉子
    const nail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 8), darkMetal);
    nail.position.copy(mount).addScaledVector(dir, 0.5);
    nail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
    this.group.add(nail);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), metal);
    head.position.copy(tip);
    head.castShadow = true;
    this.group.add(head);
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
