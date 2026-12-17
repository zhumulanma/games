/** 静态房间的网格寻路：给猫提供 A* 路径，避免直线追人时卡在家具上 */

export interface NavPoint {
  x: number;
  z: number;
}

const SQRT2 = Math.SQRT2;

export class NavGrid {
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;

  private readonly walk: Uint8Array;

  constructor(
    width: number,
    depth: number,
    isFree: (x: number, z: number, r: number) => boolean,
    agentRadius: number,
    cell = 0.35,
  ) {
    this.cell = cell;
    this.cols = Math.max(1, Math.floor(width / cell));
    this.rows = Math.max(1, Math.floor(depth / cell));
    this.walk = new Uint8Array(this.cols * this.rows);

    for (let cz = 0; cz < this.rows; cz++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const p = this.center(cx, cz);
        if (isFree(p.x, p.z, agentRadius)) this.walk[cz * this.cols + cx] = 1;
      }
    }
  }

  private center(cx: number, cz: number): NavPoint {
    return { x: (cx + 0.5) * this.cell, z: (cz + 0.5) * this.cell };
  }

  private cellOf(x: number, z: number): { cx: number; cz: number } {
    return {
      cx: Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cell))),
      cz: Math.min(this.rows - 1, Math.max(0, Math.floor(z / this.cell))),
    };
  }

  private walkableCell(cx: number, cz: number): boolean {
    if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) return false;
    return this.walk[cz * this.cols + cx] === 1;
  }

  isWalkable(x: number, z: number): boolean {
    const c = this.cellOf(x, z);
    return this.walkableCell(c.cx, c.cz);
  }

  /** 世界坐标到最近可通行点的距离（不可达时用来判断“钻进了猫进不去的缝”） */
  distanceToWalkable(x: number, z: number): number {
    if (this.isWalkable(x, z)) return 0;
    const p = this.nearestWalkable(x, z, 4);
    return p ? Math.hypot(p.x - x, p.z - z) : Infinity;
  }

  randomWalkable(): NavPoint | null {
    for (let i = 0; i < 60; i++) {
      const cx = Math.floor(Math.random() * this.cols);
      const cz = Math.floor(Math.random() * this.rows);
      if (this.walkableCell(cx, cz)) return this.center(cx, cz);
    }
    return null;
  }

  nearestWalkable(x: number, z: number, maxDist = 4): NavPoint | null {
    const c = this.cellOf(x, z);
    if (this.walkableCell(c.cx, c.cz)) return { x, z };

    const maxRing = Math.ceil(maxDist / this.cell);
    let best: NavPoint | null = null;
    let bestD = Infinity;
    for (let ring = 1; ring <= maxRing; ring++) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          if (!this.walkableCell(c.cx + dx, c.cz + dz)) continue;
          const p = this.center(c.cx + dx, c.cz + dz);
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** A*（8 邻接）。返回不含起点格心的路径；完全不可达返回 null */
  findPath(sx: number, sz: number, tx: number, tz: number): NavPoint[] | null {
    let start = this.cellOf(sx, sz);
    if (!this.walkableCell(start.cx, start.cz)) {
      const snapped = this.nearestWalkable(sx, sz, 2.5);
      if (!snapped) return null;
      start = this.cellOf(snapped.x, snapped.z);
    }
    let goal = this.cellOf(tx, tz);
    if (!this.walkableCell(goal.cx, goal.cz)) {
      const snapped = this.nearestWalkable(tx, tz, 4);
      if (!snapped) return null;
      goal = this.cellOf(snapped.x, snapped.z);
    }

    const cols = this.cols;
    const rows = this.rows;
    const startI = start.cz * cols + start.cx;
    const goalI = goal.cz * cols + goal.cx;
    if (startI === goalI) return [];

    const total = cols * rows;
    const gScore = new Float32Array(total).fill(Infinity);
    const fScore = new Float32Array(total).fill(Infinity);
    const came = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const open: number[] = [startI];

    gScore[startI] = 0;
    fScore[startI] = this.heuristic(start.cx, start.cz, goal.cx, goal.cz);
    let found = false;

    while (open.length > 0) {
      let best = 0;
      for (let i = 1; i < open.length; i++) {
        if (fScore[open[i]] < fScore[open[best]]) best = i;
      }
      const cur = open.splice(best, 1)[0];
      if (cur === goalI) {
        found = true;
        break;
      }
      if (closed[cur]) continue;
      closed[cur] = 1;

      const cx = cur % cols;
      const cz = Math.floor(cur / cols);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (!this.walkableCell(nx, nz)) continue;
          const ni = nz * cols + nx;
          if (closed[ni]) continue;
          const diagonal = dx !== 0 && dz !== 0;
          // 斜向不允许贴角穿过
          if (diagonal && (!this.walkableCell(cx + dx, cz) || !this.walkableCell(cx, cz + dz))) continue;
          const ng = gScore[cur] + (diagonal ? SQRT2 : 1);
          if (ng >= gScore[ni]) continue;
          gScore[ni] = ng;
          came[ni] = cur;
          fScore[ni] = ng + this.heuristic(nx, nz, goal.cx, goal.cz);
          open.push(ni);
        }
      }
    }

    if (!found) return null;

    const cells: NavPoint[] = [];
    for (let cur = goalI; cur !== -1; cur = came[cur]) {
      cells.push(this.center(cur % cols, Math.floor(cur / cols)));
    }
    cells.reverse();
    return this.simplify(cells);
  }

  /** 用直线可视（逐格采样）把密集格心压缩成少量拐点 */
  private simplify(points: NavPoint[]): NavPoint[] {
    if (points.length <= 2) return points;
    const out: NavPoint[] = [points[0]];
    let i = 0;
    while (i < points.length - 1) {
      let j = points.length - 1;
      for (; j > i + 1; j--) {
        if (this.lineWalkable(points[i].x, points[i].z, points[j].x, points[j].z)) break;
      }
      out.push(points[j]);
      i = j;
    }
    return out;
  }

  private lineWalkable(ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(d / (this.cell * 0.4)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!this.isWalkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  private heuristic(ax: number, az: number, bx: number, bz: number): number {
    const dx = Math.abs(ax - bx);
    const dz = Math.abs(az - bz);
    return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
  }
}