/**
 * 猫的立体表面图：地面 + 所有可站立平台（含木板桥）。
 * 支持 行走（相邻等高）/ 上跳（有高度差）/ 下落 三类转移，供猫的寻路与表面追击共用。
 */

import type { StaticPlatform } from './surfaces';

export interface SurfaceNode {
  id: number;
  /** 0 号为地面 */
  platform: boolean;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  top: number;
  bottom: number;
}

export type TransitionKind = 'walk' | 'jump' | 'drop';

export interface SurfaceEdge {
  from: number;
  to: number;
  type: TransitionKind;
  /** 平台间跳跃/行走的固定起跳点与落点；地面起跳在运行时按猫位置计算 */
  takeoffX?: number;
  takeoffZ?: number;
  landingX?: number;
  landingZ?: number;
}

export interface JumpPoint {
  takeoffX: number;
  takeoffZ: number;
  landingX: number;
  landingY: number;
  landingZ: number;
}

export interface PlannerOptions {
  width: number;
  depth: number;
  agentRadius: number;
  jumpHeight: number;
  jumpRange: number;
  landingInset: number;
  clearance: number;
}

const EPS = 1e-6;

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

function pointInRect(s: SurfaceNode, x: number, z: number, tol = 0.02): boolean {
  return x >= s.x0 - tol && x <= s.x1 + tol && z >= s.z0 - tol && z <= s.z1 + tol;
}

/** 两个矩形在水平面的最近距离（重叠为 0） */
function rectGap(a: SurfaceNode, b: SurfaceNode): number {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const dz = Math.max(0, a.z0 - b.z1, b.z0 - a.z1);
  return Math.hypot(dx, dz);
}

/** 矩形内缩后的最近点（落点 / 起跳点） */
function closestPointInInner(s: SurfaceNode, x: number, z: number, inset: number): { x: number; z: number } {
  const mx = Math.min(inset, ((s.x1 - s.x0) / 2) * 0.8);
  const mz = Math.min(inset, ((s.z1 - s.z0) / 2) * 0.8);
  return {
    x: clamp(x, s.x0 + mx, s.x1 - mx),
    z: clamp(z, s.z0 + mz, s.z1 - mz),
  };
}

/** 两矩形间的最近点对 */
function closestPoints(a: SurfaceNode, b: SurfaceNode): { ax: number; az: number; bx: number; bz: number } {
  const cx = clamp((b.x0 + b.x1) / 2, a.x0, a.x1);
  const cz = clamp((b.z0 + b.z1) / 2, a.z0, a.z1);
  const bx = clamp(cx, b.x0, b.x1);
  const bz = clamp(cz, b.z0, b.z1);
  const ax = clamp(bx, a.x0, a.x1);
  const az = clamp(bz, a.z0, a.z1);
  return { ax, az, bx, bz };
}

export class CatSurfacePlanner {
  readonly surfaces: SurfaceNode[] = [];
  private readonly byId = new Map<number, SurfaceNode>();
  private readonly edges = new Map<number, SurfaceEdge[]>();
  private readonly edgeWeights: Record<TransitionKind, number> = { walk: 1, jump: 1.1, drop: 1.4 };

  constructor(
    platforms: readonly StaticPlatform[],
    private readonly opts: PlannerOptions,
  ) {
    this.surfaces.push({
      id: 0,
      platform: false,
      x0: 0,
      z0: 0,
      x1: opts.width,
      z1: opts.depth,
      top: 0,
      bottom: 0,
    });
    for (const p of platforms) {
      // 被另一块平台完全压住的顶面（如叠放木箱下层顶面）不作为独立落脚面
      const covered = platforms.some(
        (q) =>
          q.id !== p.id &&
          q.bottom >= p.top - 0.05 &&
          q.bottom <= p.top + 0.05 &&
          q.x0 <= p.x0 + 0.02 &&
          q.x1 >= p.x1 - 0.02 &&
          q.z0 <= p.z0 + 0.02 &&
          q.z1 >= p.z1 - 0.02,
      );
      if (covered) continue;
      this.surfaces.push({
        id: p.id,
        platform: true,
        x0: p.x0,
        z0: p.z0,
        x1: p.x1,
        z1: p.z1,
        top: p.top,
        bottom: p.bottom,
      });
    }
    for (const s of this.surfaces) {
      this.byId.set(s.id, s);
      this.edges.set(s.id, []);
    }
    this.buildEdges();
  }

  getSurface(id: number): SurfaceNode | null {
    return this.byId.get(id) ?? null;
  }

  private edge(from: number, edge: SurfaceEdge) {
    this.edges.get(from)!.push(edge);
  }

  private buildEdges() {
    const n = this.surfaces.length;
    for (let i = 0; i < n; i++) {
      const a = this.surfaces[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.surfaces[j];
        const delta = b.top - a.top;
        const gap = rectGap(a, b);

        // 行走：高度几乎一致且水平相邻/重叠（木板桥与家具顶面）
        if (Math.abs(delta) <= 0.15 && gap <= 0.05) {
          const cp = closestPoints(a, b);
          const portalX = (cp.ax + cp.bx) / 2;
          const portalZ = (cp.az + cp.bz) / 2;
          this.edge(a.id, { from: a.id, to: b.id, type: 'walk', takeoffX: portalX, takeoffZ: portalZ });
          this.edge(b.id, { from: b.id, to: a.id, type: 'walk', takeoffX: portalX, takeoffZ: portalZ });
          continue;
        }

        // 上跳：低处 → 高处
        if (delta > 0.15 && delta <= this.opts.jumpHeight + EPS) {
          this.tryAddJump(a, b);
        } else if (-delta > 0.15 && -delta <= this.opts.jumpHeight + EPS) {
          this.tryAddJump(b, a);
        }
        // 从高处落向相邻低处平台
        if (delta < -0.15 && gap <= 0.5) {
          this.edge(a.id, { from: a.id, to: b.id, type: 'drop' });
        } else if (delta > 0.15 && gap <= 0.5) {
          this.edge(b.id, { from: b.id, to: a.id, type: 'drop' });
        }
      }
    }

    // 任何平台都可以直接走落/跳落到地面
    for (const s of this.surfaces) {
      if (s.platform) this.edge(s.id, { from: s.id, to: 0, type: 'drop' });
    }
  }

  private tryAddJump(from: SurfaceNode, to: SurfaceNode) {
    if (!from.platform) {
      // 地面起跳：只要目标高度允许且存在净空合格的落点即可，起跳点在运行时按猫位置计算
      const center = closestPointInInner(to, (to.x0 + to.x1) / 2, (to.z0 + to.z1) / 2, this.opts.landingInset);
      if (!this.hasClearance(to, center.x, center.z)) return;
      this.edge(from.id, { from: from.id, to: to.id, type: 'jump' });
      return;
    }

    const cp = closestPoints(from, to);
    const landing = closestPointInInner(to, cp.bx, cp.bz, this.opts.landingInset);
    if (!this.hasClearance(to, landing.x, landing.z)) return;
    const takeoff = closestPointInInner(from, landing.x, landing.z, 0.05);
    const dist = Math.hypot(landing.x - takeoff.x, landing.z - takeoff.z);
    if (dist > this.opts.jumpRange + EPS) return;
    this.edge(from.id, {
      from: from.id,
      to: to.id,
      type: 'jump',
      takeoffX: takeoff.x,
      takeoffZ: takeoff.z,
      landingX: landing.x,
      landingZ: landing.z,
    });
  }

  /** 落点上方净空与房间边界检查 */
  private hasClearance(target: SurfaceNode, x: number, z: number): boolean {
    const margin = 0.34;
    if (x < margin || x > this.opts.width - margin || z < margin || z > this.opts.depth - margin) {
      return false;
    }
    for (const q of this.surfaces) {
      if (!q.platform || q.id === target.id) continue;
      if (!pointInRect(q, x, z, 0.02)) continue;
      // 头顶有另一块平台（例如叠放木箱的下层顶部）则不能作为落点
      if (q.bottom > target.top - 0.05 && q.bottom < target.top + this.opts.clearance) return false;
    }
    return true;
  }

  /** 起跳时猫所在的表面 id（0 = 地面） */
  surfaceAt(x: number, z: number, y: number): number {
    let best: SurfaceNode | null = null;
    for (const s of this.surfaces) {
      if (!s.platform) continue;
      if (!pointInRect(s, x, z, 0.05)) continue;
      if (Math.abs(s.top - y) > 0.16) continue;
      if (!best || s.top > best.top) best = s;
    }
    return best ? best.id : 0;
  }

  /** 玩家脚底所在表面 */
  surfaceForFoot(x: number, z: number, footY: number): number {
    let best: SurfaceNode | null = null;
    let bestD = 0.35;
    for (const s of this.surfaces) {
      if (!s.platform) continue;
      if (!pointInRect(s, x, z, 0.06)) continue;
      const d = Math.abs(s.top - footY);
      if (d <= bestD) {
        bestD = d;
        best = s;
      }
    }
    return best ? best.id : 0;
  }

  /** 地面上的猫起跳：按当前位置选最近且可站立的侧面 */
  groundJumpPoints(toId: number, catX: number, catZ: number): JumpPoint | null {
    const to = this.byId.get(toId);
    if (!to || !to.platform) return null;
    const inset = Math.min(
      this.opts.landingInset,
      ((to.x1 - to.x0) / 2) * 0.8,
      ((to.z1 - to.z0) / 2) * 0.8,
    );
    const standOff = this.opts.agentRadius + 0.1;
    const lx0 = to.x0 + inset;
    const lx1 = to.x1 - inset;
    const lz0 = to.z0 + inset;
    const lz1 = to.z1 - inset;

    const sides: {
      bx: number;
      bz: number;
      ox: number;
      oz: number;
      landingX: number;
      landingZ: number;
      dist: number;
    }[] = [
      {
        bx: clamp(catX, to.x0, to.x1),
        bz: to.z0,
        ox: 0,
        oz: -1,
        landingX: clamp(catX, lx0, lx1),
        landingZ: lz0,
        dist: 0,
      },
      {
        bx: clamp(catX, to.x0, to.x1),
        bz: to.z1,
        ox: 0,
        oz: 1,
        landingX: clamp(catX, lx0, lx1),
        landingZ: lz1,
        dist: 0,
      },
      {
        bx: to.x0,
        bz: clamp(catZ, to.z0, to.z1),
        ox: -1,
        oz: 0,
        landingX: lx0,
        landingZ: clamp(catZ, lz0, lz1),
        dist: 0,
      },
      {
        bx: to.x1,
        bz: clamp(catZ, to.z0, to.z1),
        ox: 1,
        oz: 0,
        landingX: lx1,
        landingZ: clamp(catZ, lz0, lz1),
        dist: 0,
      },
    ];
    for (const s of sides) s.dist = Math.hypot(catX - s.bx, catZ - s.bz);
    sides.sort((a, b) => a.dist - b.dist);

    const roomMargin = 0.34;
    for (const s of sides) {
      const tx = s.bx + s.ox * standOff;
      const tz = s.bz + s.oz * standOff;
      if (tx < roomMargin || tx > this.opts.width - roomMargin) continue;
      if (tz < roomMargin || tz > this.opts.depth - roomMargin) continue;
      if (!this.hasClearance(to, s.landingX, s.landingZ)) continue;
      const dist = Math.hypot(s.landingX - tx, s.landingZ - tz);
      if (dist > this.opts.jumpRange + EPS) continue;
      return {
        takeoffX: tx,
        takeoffZ: tz,
        landingX: s.landingX,
        landingY: to.top,
        landingZ: s.landingZ,
      };
    }
    return null;
  }

  /** 短路径规划：返回从 from 到 to 的转移序列；不可达返回 null */
  plan(fromId: number, toId: number): SurfaceEdge[] | null {
    if (fromId === toId) return [];
    const ids = [...this.byId.keys()];
    const dist = new Map<number, number>();
    const prev = new Map<number, SurfaceEdge>();
    const visited = new Set<number>();
    for (const id of ids) dist.set(id, Infinity);
    dist.set(fromId, 0);

    while (true) {
      let cur = -1;
      let best = Infinity;
      for (const id of ids) {
        if (visited.has(id)) continue;
        const d = dist.get(id)!;
        if (d < best) {
          best = d;
          cur = id;
        }
      }
      if (cur < 0) break;
      if (cur === toId) break;
      visited.add(cur);
      for (const e of this.edges.get(cur) ?? []) {
        if (visited.has(e.to)) continue;
        const nd = best + this.edgeWeights[e.type];
        if (nd < (dist.get(e.to) ?? Infinity) - EPS) {
          dist.set(e.to, nd);
          prev.set(e.to, e);
        }
      }
    }

    if (!isFinite(dist.get(toId) ?? Infinity)) return null;
    const path: SurfaceEdge[] = [];
    let cur = toId;
    while (cur !== fromId) {
      const e = prev.get(cur);
      if (!e) return null;
      path.push(e);
      cur = e.from;
    }
    path.reverse();
    return path;
  }
}
