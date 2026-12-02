/** 纯 Rapier 房间碰撞体，与服务端权威模拟共用 */

import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../config';
import type { Vector3 } from './ballPhysics';

export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface PhysicsKnockable {
  body: RAPIER.RigidBody;
  armed: boolean;
  pos: Vector3;
}

const { width: W, depth: D, wallHeight: H } = CONFIG.world;

function multiplyQuaternion(a: Quaternion, b: Quaternion): Quaternion {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** 与客户端 Room 使用相同尺寸的纯物理房间 */
export class RoomPhysics {
  readonly spawnPoints: Vector3[] = [
    { x: 2.4, y: 0.32, z: 3.2 },
    { x: 15.6, y: 0.32, z: 2.6 },
    { x: 3.0, y: 0.32, z: 11.6 },
    { x: 16.6, y: 0.32, z: 12.6 },
    { x: 9.0, y: 0.32, z: 5.6 },
    { x: 9.0, y: 0.32, z: 13.2 },
  ];
  readonly knockables: PhysicsKnockable[] = [];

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

  constructor(private readonly world: RAPIER.World) {
    this.build();
  }

  private fixedBody(x: number, y: number, z: number, q?: Quaternion): RAPIER.RigidBody {
    const desc = RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z);
    if (q) desc.setRotation(q);
    return this.world.createRigidBody(desc);
  }

  private box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, q?: Quaternion) {
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setFriction(0.85).setRestitution(0.02),
      this.fixedBody(cx, cy, cz, q),
    );
    if (sy > 0.25) {
      const b = { x0: cx - sx / 2, z0: cz - sz / 2, x1: cx + sx / 2, z1: cz + sz / 2 };
      this.blocked.push(b);
      this.catBlocked.push(b);
    }
    this.registerPlatform(cx, cy, cz, sx, sy, sz);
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

  isFree(x: number, z: number, r = 0.4): boolean {
    if (x < 0.55 || x > W - 0.55 || z < 0.55 || z > D - 0.55) return false;
    return !this.blocked.some((b) => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r);
  }

  /** 猫能否站在该点（家具、斜坡、拖把都算障碍） */
  isFreeForCat(x: number, z: number, r = 0.31): boolean {
    if (x < 0.55 || x > W - 0.55 || z < 0.55 || z > D - 0.55) return false;
    return !this.catBlocked.some((b) => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r);
  }

  /** 球心在 (x,z)、半径 r 时是否与静态家具分离（允许 0.02 m 接触容差） */
  ballFits(x: number, z: number, r: number): boolean {
    const tol = 0.02;
    if (x < r - tol || x > W - r + tol || z < r - tol || z > D - r + tol) return false;
    return !this.blocked.some(
      (b) => x > b.x0 - r + tol && x < b.x1 + r - tol && z > b.z0 - r + tol && z < b.z1 + r - tol,
    );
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

  private ramp(lowX: number, lowZ: number, dirX: number, dirZ: number, angleDeg: number, height: number, boardWidth: number) {
    const theta = (angleDeg * Math.PI) / 180;
    const len = height / Math.sin(theta);
    const dl = Math.hypot(dirX, dirZ) || 1;
    const dx = dirX / dl;
    const dz = dirZ / dl;
    const yaw = Math.atan2(-dz, dx);
    const qYaw = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const qTilt = { x: 0, y: 0, z: Math.sin(theta / 2), w: Math.cos(theta / 2) };
    const q = multiplyQuaternion(qYaw, qTilt);
    const half = len / 2;
    const cx = lowX + dx * half * Math.cos(theta);
    const cz = lowZ + dz * half * Math.cos(theta);
    const cy = half * Math.sin(theta) + 0.03;

    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(len / 2, 0.04, boardWidth / 2).setFriction(0.95).setRestitution(0),
      this.fixedBody(cx, cy, cz, q),
    );

    // 斜坡占地对猫的寻路来说不可通行（玩家仍可滚上去）
    const a = (len * Math.cos(theta)) / 2;
    const b = boardWidth / 2;
    const hx = Math.abs(dx) * a + Math.abs(dz) * b;
    const hz = Math.abs(dz) * a + Math.abs(dx) * b;
    this.catBlocked.push({ x0: cx - hx, z0: cz - hz, x1: cx + hx, z1: cz + hz });
  }

  private build() {
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(W / 2, 0.2, D / 2).setFriction(1),
      this.fixedBody(W / 2, -0.2, D / 2),
    );

    this.box(W / 2, H / 2, -0.1, W + 0.4, H, 0.2);
    this.box(W / 2, H / 2, D + 0.1, W + 0.4, H, 0.2);
    this.box(-0.1, H / 2, D / 2, 0.2, H, D + 0.4);
    this.box(W + 0.1, H / 2, D / 2, 0.2, H, D + 0.4);

    this.sofa(4.0, 8.6, 1);
    this.sofa(14.2, 4.0, -1);
    this.table(9.6, 11.6);
    this.box(0.85, 1, 6.6, 0.5, 2, 2.4);
    this.box(15.0, 1, 13.55, 2, 2, 0.45);
    this.box(11.2, 1, 8.0, 0.5, 2, 2.4);
    this.box(12.3, 1, 8.0, 0.5, 2, 2.4);
    this.box(6.6, 0.35, 2.2, 0.7, 0.7, 0.7);
    this.box(7.35, 0.35, 2.2, 0.7, 0.7, 0.7);
    this.box(13.6, 0.35, 11.4, 0.7, 0.7, 0.7);
    this.box(14.85, 0.35, 11.4, 0.7, 0.7, 0.7);
    this.box(16.2, 0.35, 6.6, 0.7, 0.7, 0.7);
    this.box(16.2, 1.05, 6.6, 0.7, 0.7, 0.7);
    this.chair(5.6, 2.8, 1);
    this.chair(16.0, 9.8, -1);
    this.coffeeTable(9.2, 3.6);
    this.ramp(6.76, 8.6, -1, 0, 30, 0.9, 0.9);
    this.ramp(7.23, 11.6, 1, 0, 30, 0.79, 0.9);
    this.mop();
  }

  private sofa(cx: number, cz: number, backZ: 1 | -1) {
    this.box(cx, 0.675, cz, 2.4, 0.45, 1);
    this.box(cx, 0.725, cz + backZ * 0.41, 2.4, 0.55, 0.18);
    for (const dx of [-1.02, 1.02]) {
      for (const dz of [-0.36, 0.36]) this.box(cx + dx, 0.225, cz + dz, 0.12, 0.45, 0.12);
    }
  }

  private table(cx: number, cz: number) {
    this.box(cx, 0.75, cz, 2, 0.08, 1);
    // 猫的体型钻不过桌底，整块桌面占地都算障碍
    this.catBlocked.push({ x0: cx - 1, z0: cz - 0.5, x1: cx + 1, z1: cz + 0.5 });
    for (const dx of [-0.9, 0.9]) {
      for (const dz of [-0.4, 0.4]) this.box(cx + dx, 0.355, cz + dz, 0.1, 0.71, 0.1);
    }
  }

  private chair(cx: number, cz: number, backZ: 1 | -1) {
    this.box(cx, 0.45, cz, 0.52, 0.08, 0.52);
    this.box(cx, 0.78, cz + backZ * 0.22, 0.52, 0.55, 0.07);
    for (const dx of [-0.21, 0.21]) {
      for (const dz of [-0.21, 0.21]) this.box(cx + dx, 0.225, cz + dz, 0.06, 0.45, 0.06);
    }
  }

  /** 低矮茶几：顶面 0.60 m，桌底 0.52 m 净高，小球可以钻进去躲猫 */
  private coffeeTable(cx: number, cz: number) {
    this.box(cx, 0.56, cz, 1.5, 0.08, 0.9);
    // 猫的体型钻不过桌底，整块占地都算障碍
    this.catBlocked.push({ x0: cx - 0.75, z0: cz - 0.45, x1: cx + 0.75, z1: cz + 0.45 });
    for (const dx of [-0.65, 0.65]) {
      for (const dz of [-0.35, 0.35]) this.box(cx + dx, 0.25, cz + dz, 0.08, 0.5, 0.08);
    }
  }

  private mop() {
    const height = 2.3;
    const lean = -0.22;
    const q = { x: 0, y: 0, z: Math.sin(lean / 2), w: Math.cos(lean / 2) };
    const pos = { x: 17.48, y: 1.05, z: 6.0 };
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(pos.x, pos.y, pos.z).setRotation(q),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(height / 2, 0.055).setFriction(0.7).setRestitution(0.05).setDensity(260),
      body,
    );
    this.knockables.push({ body, armed: true, pos });
    // 拖把底座占地，让猫绕开而不是撞上去
    this.catBlocked.push({ x0: pos.x - 0.12, z0: pos.z - 0.12, x1: pos.x + 0.12, z1: pos.z + 0.12 });
  }

  knockDown(impactDir: Vector3) {
    for (const k of this.knockables) {
      if (!k.armed) continue;
      k.armed = false;
      k.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      k.body.setAngvel({ x: impactDir.z * 2.2, y: 0, z: -impactDir.x * 2.2 }, true);
      k.body.applyImpulse({ x: impactDir.x * 1.2, y: 0.4, z: impactDir.z * 1.2 }, true);
    }
  }

  get mopDown(): boolean {
    return this.knockables.some((k) => !k.armed);
  }
}
