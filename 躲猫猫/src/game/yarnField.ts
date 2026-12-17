import * as THREE from 'three';
import { CONFIG, rand } from '../config';
import type { Room } from '../scene/room';

export interface YarnItem {
  len: number;
  pos: THREE.Vector3;
  group: THREE.Group;
}

const PALETTE = [0xf2e2c4, 0xe79ab1, 0x8fd0c8, 0xbfa8e2, 0xf0c36a];

/** 散落在地上的毛线 */
export class YarnField {
  readonly items: YarnItem[] = [];

  private timer = CONFIG.yarn.respawnMin;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly room: Room,
    private readonly playerCount = 2,
  ) {
    this.spawn(this.initialCount());
  }

  private initialCount(): number {
    return Math.max(
      CONFIG.yarn.initialMin,
      Math.round(CONFIG.yarn.initialPerPlayer * this.playerCount),
    );
  }

  private respawnAmount(): number {
    return Math.max(
      CONFIG.yarn.respawnMinCount,
      Math.round(CONFIG.yarn.respawnPerPlayer * this.playerCount),
    );
  }

  private makeMesh(color: number, x: number, z: number, y = 0): THREE.Group {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.95 });
    const variant = Math.floor(Math.random() * 4);

    if (variant === 0) {
      // 盘成几圈的毛线团
      const coils = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < coils; i++) {
        const torus = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.032, 8, 18), mat);
        torus.rotation.x = Math.PI / 2 + rand(-0.15, 0.15);
        torus.rotation.z = rand(0, Math.PI);
        torus.position.set(rand(-0.06, 0.06), 0.06 + i * 0.012, rand(-0.06, 0.06));
        torus.castShadow = true;
        group.add(torus);
      }
    } else if (variant === 1) {
      // 松散缠绕的线团
      const count = 5 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        const torus = new THREE.Mesh(new THREE.TorusGeometry(rand(0.06, 0.1), 0.02, 6, 12), mat);
        torus.position.set(rand(-0.07, 0.07), 0.05 + rand(0, 0.07), rand(-0.07, 0.07));
        torus.rotation.set(rand(0, Math.PI), rand(0, Math.PI), rand(0, Math.PI));
        torus.castShadow = true;
        group.add(torus);
      }
    } else if (variant === 2) {
      // 一根散落在地上的弯曲线
      const dir = rand(0, Math.PI * 2);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 6; i++) {
        const d = i * 0.055;
        pts.push(
          new THREE.Vector3(
            Math.cos(dir) * d + rand(-0.04, 0.04),
            0.028,
            Math.sin(dir) * d + rand(-0.04, 0.04),
          ),
        );
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const strand = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.022, 5, false), mat);
      strand.castShadow = true;
      group.add(strand);
    } else {
      // 小线轴
      const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a3b, roughness: 0.85 });
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 10), wood);
      core.rotation.z = Math.PI / 2;
      core.position.y = 0.055;
      core.castShadow = true;
      group.add(core);
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 14), mat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set((i - 1) * 0.028, 0.055, 0);
        ring.castShadow = true;
        group.add(ring);
      }
    }

    group.position.set(x, y, z);
    return group;
  }

  spawn(n: number, at?: THREE.Vector3) {
    for (let i = 0; i < n; i++) {
      if (this.items.length >= CONFIG.yarn.max) return;

      let x = 0;
      let z = 0;
      let y = 0;
      if (at) {
        x = THREE.MathUtils.clamp(
          at.x + rand(-CONFIG.cat.loseRadius, CONFIG.cat.loseRadius),
          0.8,
          CONFIG.world.width - 0.8,
        );
        z = THREE.MathUtils.clamp(
          at.z + rand(-CONFIG.cat.loseRadius, CONFIG.cat.loseRadius),
          0.8,
          CONFIG.world.depth - 0.8,
        );
        y = this.room.groundHeightAt(x, z);
      } else {
        let placed = false;
        const onFurniture = this.items.reduce((n, it) => n + (it.pos.y > 0.3 ? 1 : 0), 0);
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

      const len = +rand(CONFIG.yarn.minLen, CONFIG.yarn.maxLen).toFixed(1);
      const group = this.makeMesh(PALETTE[Math.floor(Math.random() * PALETTE.length)], x, z, y);
      this.scene.add(group);
      this.items.push({ len, pos: new THREE.Vector3(x, y + 0.06, z), group });
    }
  }

  /** 在指定位置掉落一团指定长度的毛线（断开技能等使用） */
  spawnExact(len: number, at: THREE.Vector3) {
    if (this.items.length >= CONFIG.yarn.max || len <= 0) return;
    const x = THREE.MathUtils.clamp(at.x, 0.8, CONFIG.world.width - 0.8);
    const z = THREE.MathUtils.clamp(at.z, 0.8, CONFIG.world.depth - 0.8);
    const y = this.room.groundHeightAt(x, z);
    const group = this.makeMesh(PALETTE[Math.floor(Math.random() * PALETTE.length)], x, z, y);
    this.scene.add(group);
    this.items.push({ len, pos: new THREE.Vector3(x, y + 0.06, z), group });
  }

  update(dt: number) {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = rand(CONFIG.yarn.respawnMin, CONFIG.yarn.respawnMax);
      this.spawn(this.respawnAmount());
    }
  }

  findNear(p: THREE.Vector3, radius: number, footY?: number): YarnItem | null {
    let best: YarnItem | null = null;
    let bestD = radius * radius;
    for (const item of this.items) {
      if (footY !== undefined && Math.abs(item.pos.y - footY) > 0.55) continue;
      const dx = item.pos.x - p.x;
      const dz = item.pos.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = item;
      }
    }
    return best;
  }

  remove(item: YarnItem) {
    const i = this.items.indexOf(item);
    if (i >= 0) this.items.splice(i, 1);
    this.scene.remove(item.group);
  }
}
