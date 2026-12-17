import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../config';
import type { Room } from '../scene/room';
import type { Cat } from './cat';

export interface PushPropView {
  x: number;
  y: number;
  z: number;
  armed: boolean;
}

interface PushItemDef {
  x: number;
  z: number;
  radius: number;
  halfHeight: number;
  color: number;
  lid: number;
}

interface PushItem {
  body: RAPIER.RigidBody;
  group: THREE.Group;
  radius: number;
  halfHeight: number;
  /** 最近一次停留的支撑面高度：只有从足够高的家具顶面滑落才会进入可砸晕状态 */
  lastSupportY: number;
  /** 已从高处坠落且尚未落地/砸中，具备砸晕猫的条件 */
  armed: boolean;
  hitCd: number;
}

/** 少量摆放在较高家具顶部的小罐子/小物件，可被玩家滚动推动 */
const SPOTS: PushItemDef[] = [
  // 中部抽屉柜（1.2m）
  { x: 11.75, z: 10.94, radius: 0.095, halfHeight: 0.11, color: 0x4f8fa8, lid: 0xe8dcc8 },
  // 东北抽屉柜（1.2m）
  { x: 17.5, z: 11.38, radius: 0.09, halfHeight: 0.12, color: 0xc95a4a, lid: 0xe8dcc8 },
  // 中部书架顶木平台（2.0m）
  { x: 11.75, z: 8.475, radius: 0.105, halfHeight: 0.13, color: 0xd6a34a, lid: 0x8b5e34 },
  // 西侧高柜（2.0m）
  { x: 0.8, z: 8.7, radius: 0.09, halfHeight: 0.125, color: 0x7f9a6a, lid: 0xe8dcc8 },
  // 东北高柜（2.0m）
  { x: 17.4, z: 13.45, radius: 0.1, halfHeight: 0.115, color: 0x9a74b0, lid: 0xe8dcc8 },
];

const CAT_HEIGHT = 0.96;
const CAT_CAPSULE_RADIUS = 0.3;

/**
 * 高处小物件系统：动态刚体摆在家具顶面，玩家滚动可推动；
 * 从高处坠落后砸中猫，猫会像被大毛线球撞到一样眩晕。
 * 小物件整局只生成一次，不会刷新。
 */
export class PushItems {
  private readonly items: PushItem[] = [];

  constructor(
    private readonly physics: RAPIER.World,
    private readonly scene: THREE.Scene,
    private readonly room: Room,
  ) {
    for (const def of SPOTS) this.spawn(def);
  }

  private spawn(def: PushItemDef) {
    const top = this.room.groundHeightAt(def.x, def.z);
    const y = top + def.halfHeight + 0.004;

    const group = this.createMesh(def);
    group.position.set(def.x, y, def.z);
    this.scene.add(group);

    const body = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(def.x, y, def.z)
        .setLinearDamping(0.2)
        .setAngularDamping(0.45)
        .setCcdEnabled(true),
    );
    this.physics.createCollider(
      RAPIER.ColliderDesc.cylinder(def.halfHeight, def.radius)
        .setFriction(0.55)
        .setRestitution(0.24)
        .setDensity(320),
      body,
    );

    this.items.push({
      body,
      group,
      radius: def.radius,
      halfHeight: def.halfHeight,
      lastSupportY: top,
      armed: false,
      hitCd: 0,
    });
  }

  private createMesh(def: PushItemDef): THREE.Group {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: def.color,
      roughness: 0.62,
      metalness: 0.12,
    });
    const lidMat = new THREE.MeshStandardMaterial({
      color: def.lid,
      roughness: 0.5,
      metalness: 0.28,
    });

    const can = new THREE.Mesh(
      new THREE.CylinderGeometry(def.radius, def.radius * 0.95, def.halfHeight * 2, 14),
      bodyMat,
    );
    can.castShadow = true;
    can.receiveShadow = true;
    group.add(can);

    const lid = new THREE.Mesh(
      new THREE.CylinderGeometry(def.radius * 1.04, def.radius * 1.04, 0.034, 14),
      lidMat,
    );
    lid.position.y = def.halfHeight - 0.012;
    lid.castShadow = true;
    group.add(lid);

    const band = new THREE.Mesh(
      new THREE.TorusGeometry(def.radius * 1.01, 0.011, 6, 18),
      lidMat,
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = -def.halfHeight * 0.15;
    group.add(band);

    return group;
  }

  /**
   * 每帧在物理步进后调用：更新坠落状态并检测是否砸中猫。
   * @param onStun 成功砸晕一只猫时回调，参数表示猫被砸中前是否在睡觉
   */
  update(dt: number, cats: Cat[], onStun?: (wasSleeping: boolean) => void) {
    const cfg = CONFIG.pushProps;

    for (const item of this.items) {
      item.hitCd = Math.max(0, item.hitCd - dt);
      const t = item.body.translation();
      const v = item.body.linvel();
      const bottom = t.y - item.halfHeight;
      // 高度感知的支撑面：在桥/桌下方时不会被错误抬到台面上
      const supportY = this.room.supportHeightAt(t.x, t.z, bottom + 0.08);
      const onSurface = bottom <= supportY + 0.07 && v.y > -0.9;

      if (onSurface) {
        // 落在家具或地面上：记录当前支撑面并解除坠落状态，地面上滚动不会再砸晕猫
        item.lastSupportY = supportY;
        item.armed = false;
      } else if (
        !item.armed &&
        item.lastSupportY >= cfg.minSourceHeight &&
        v.y < -cfg.minFallSpeed
      ) {
        // 从较高的家具顶面滑落并开始下坠：具备砸晕猫的条件
        item.armed = true;
      }

      if (!item.armed || item.hitCd > 0) continue;

      for (const cat of cats) {
        // 正在玩耍（抓住玩家）的猫不打断，避免玩家保持被抓状态
        if (cat.state === 'PLAY') continue;
        const cp = cat.position;
        const dx = t.x - cp.x;
        const dz = t.z - cp.z;
        const reach = CAT_CAPSULE_RADIUS + item.radius + 0.12;
        if (Math.hypot(dx, dz) > reach) continue;
        const catTop = cp.y + CAT_HEIGHT;
        if (t.y + item.halfHeight < cp.y || t.y - item.halfHeight > catTop) continue;
        if (cat.isImmune) {
          item.hitCd = Math.max(item.hitCd, 0.25);
          continue;
        }

        const wasSleeping = cat.isSleeping;
        if (!cat.stun(CONFIG.cat.stun.duration)) continue;

        item.armed = false;
        item.hitCd = cfg.hitCooldown;
        // 弹开后不再继承原先的高度，避免一次坠落连续砸晕多只猫
        item.lastSupportY = 0;

        // 从猫身上弹开，避免继续压在同一只猫头顶
        const len = Math.hypot(dx, dz) || 1;
        const nx = dx / len;
        const nz = dz / len;
        const hv = Math.hypot(v.x, v.z);
        const bx = hv > 0.15 ? v.x / hv : -nx * 0.4;
        const bz = hv > 0.15 ? v.z / hv : -nz * 0.4;
        item.body.setLinvel(
          {
            x: bx * cfg.bounceSide + nx * cfg.bounceSide * 0.6,
            y: cfg.bounceUp,
            z: bz * cfg.bounceSide + nz * cfg.bounceSide * 0.6,
          },
          true,
        );
        item.body.setAngvel({ x: 4.5, y: 1.8, z: -3.2 }, true);

        onStun?.(wasSleeping);
        break;
      }
    }
  }

  /** 把物理位置/旋转同步到渲染网格 */
  sync() {
    for (const item of this.items) {
      const t = item.body.translation();
      const r = item.body.rotation();
      item.group.position.set(t.x, t.y, t.z);
      item.group.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }

  /** 调试信息 */
  view(): PushPropView[] {
    return this.items.map((item) => {
      const t = item.body.translation();
      return {
        x: +t.x.toFixed(2),
        y: +t.y.toFixed(3),
        z: +t.z.toFixed(2),
        armed: item.armed,
      };
    });
  }
}
