import { CONFIG, rand } from '../config';
import type { RoomPhysics } from '../shared/roomPhysics';
import type { Vector3 } from '../shared/ballPhysics';
import type { YarnSnapshot } from '../shared/protocol';

export interface ServerYarn {
  id: number;
  x: number;
  y: number;
  z: number;
  len: number;
}

/** 服务端散落毛线：生成、刷新与拾取查询 */
export class ServerYarns {
  readonly items: ServerYarn[] = [];

  private nextId = 1;
  private timer = CONFIG.yarn.respawnMin;
  private playerCount = 1;

  constructor(private readonly room: RoomPhysics) {
    this.spawn(this.initialCount());
  }

  private initialCount(): number {
    return Math.max(CONFIG.yarn.initialMin, Math.round(CONFIG.yarn.initialPerPlayer * this.playerCount));
  }

  private respawnAmount(): number {
    return Math.max(
      CONFIG.yarn.respawnMinCount,
      Math.round(CONFIG.yarn.respawnPerPlayer * this.playerCount),
    );
  }

  /** 玩家人数变化时补足到对应的初始数量 */
  setPlayerCount(n: number) {
    this.playerCount = Math.max(1, n);
    const want = this.initialCount();
    if (this.items.length < want) this.spawn(want - this.items.length);
  }

  spawn(n: number, at?: Vector3) {
    for (let i = 0; i < n; i++) {
      if (this.items.length >= CONFIG.yarn.max) return;

      let x = 0;
      let y = 0;
      let z = 0;
      if (at) {
        x = Math.min(CONFIG.world.width - 0.8, Math.max(0.8, at.x + rand(-CONFIG.cat.loseRadius, CONFIG.cat.loseRadius)));
        z = Math.min(CONFIG.world.depth - 0.8, Math.max(0.8, at.z + rand(-CONFIG.cat.loseRadius, CONFIG.cat.loseRadius)));
        y = this.room.groundHeightAt(x, z);
      } else {
        let placed = false;
        const onFurniture = this.items.reduce((n, it) => n + (it.y > 0.3 ? 1 : 0), 0);
        const allowFurniture =
          onFurniture < Math.ceil((this.items.length + 1) * CONFIG.yarn.platformMaxRatio);
        if (allowFurniture && Math.random() < CONFIG.yarn.platformChance) {
          const spot = this.room.spawnPointOnPlatform();
          if (spot) {
            x = spot.x;
            z = spot.z;
            y = spot.y;
            placed = true;
          }
        }
        if (!placed) {
          let ok = false;
          for (let tries = 0; tries < 40 && !ok; tries++) {
            x = rand(0.8, CONFIG.world.width - 0.8);
            z = rand(0.8, CONFIG.world.depth - 0.8);
            ok = this.room.isFree(x, z, 0.45);
          }
          if (!ok) continue;
          y = 0;
        }
      }

      this.items.push({
        id: this.nextId++,
        x,
        y,
        z,
        len: +rand(CONFIG.yarn.minLen, CONFIG.yarn.maxLen).toFixed(1),
      });
    }
  }

  /** 在指定位置掉落一团指定长度的毛线（断开技能等使用） */
  spawnExact(len: number, at: Vector3) {
    if (this.items.length >= CONFIG.yarn.max || len <= 0) return;
    const x = Math.min(CONFIG.world.width - 0.8, Math.max(0.8, at.x));
    const z = Math.min(CONFIG.world.depth - 0.8, Math.max(0.8, at.z));
    const y = this.room.groundHeightAt(x, z);
    this.items.push({ id: this.nextId++, x, y, z, len });
  }

  update(dt: number) {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = rand(CONFIG.yarn.respawnMin, CONFIG.yarn.respawnMax);
      this.spawn(this.respawnAmount());
    }
  }

  findNear(p: Vector3, radius: number, footY?: number): ServerYarn | null {
    let best: ServerYarn | null = null;
    let bestD = radius * radius;
    for (const item of this.items) {
      if (footY !== undefined && Math.abs(item.y - footY) > 0.55) continue;
      const d = (item.x - p.x) ** 2 + (item.z - p.z) ** 2;
      if (d < bestD) {
        best = item;
        bestD = d;
      }
    }
    return best;
  }

  remove(item: ServerYarn) {
    const i = this.items.indexOf(item);
    if (i >= 0) this.items.splice(i, 1);
  }

  snapshots(): YarnSnapshot[] {
    return this.items.map((item) => ({ ...item, active: true }));
  }
}