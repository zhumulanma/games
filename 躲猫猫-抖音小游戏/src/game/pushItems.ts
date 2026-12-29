import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../config';
import { PUSH_PROP_PHYSICS, PUSH_PROP_SPOTS, type PushItemDef } from '../shared/pushProps';
import { createPushPropMesh } from '../shared/pushPropMesh';
import type { Room } from '../scene/room';
import type { Cat } from './cat';

export interface PushPropView {
  x: number;
  y: number;
  z: number;
  armed: boolean;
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
  /** 玩家最近接触推动后的剩余有效时长（秒）：只有玩家推落的小物件才允许砸晕猫 */
  playerPushT: number;
  hitCd: number;
}

type PushPlayer = { ball: { body: RAPIER.RigidBody; radius: number } };

const SPOTS: PushItemDef[] = PUSH_PROP_SPOTS;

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
    const y = top + def.hy + 0.004;

    const group = createPushPropMesh(def);
    group.position.set(def.x, y, def.z);
    this.scene.add(group);

    const body = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(def.x, y, def.z)
        .setLinearDamping(PUSH_PROP_PHYSICS.linearDamping)
        .setAngularDamping(PUSH_PROP_PHYSICS.angularDamping)
        // 锁定全部旋转：只做水平滑移，防止倾倒或转开后毛线球从旁边绕过/跨过
        .enabledRotations(false, false, false)
        .setCcdEnabled(true),
    );
    const colliderDesc =
      def.kind === 'vase'
        ? RAPIER.ColliderDesc.cylinder(def.hy, def.radius)
        : RAPIER.ColliderDesc.cuboid(def.hx, def.hy, def.hz);
    this.physics.createCollider(
      colliderDesc
        .setMass(def.mass)
        .setFriction(PUSH_PROP_PHYSICS.friction)
        .setRestitution(PUSH_PROP_PHYSICS.restitution),
      body,
    );

    this.items.push({
      body,
      group,
      radius: def.radius,
      halfHeight: def.hy,
      lastSupportY: top,
      armed: false,
      playerPushT: 0,
      hitCd: 0,
    });
  }

  /**
   * 每帧在物理步进后调用：更新坠落状态并检测是否砸中猫。
   * @param players 用于判定小物件是否被玩家推动（猫自己撞落的不砸晕猫）
   * @param onStun 成功砸晕一只猫时回调，参数表示猫被砸中前是否在睡觉
   */
  update(dt: number, cats: Cat[], players: ReadonlyArray<PushPlayer>, onStun?: (wasSleeping: boolean) => void) {
    const cfg = CONFIG.pushProps;

    for (const item of this.items) {
      item.hitCd = Math.max(0, item.hitCd - dt);
      item.playerPushT = Math.max(0, item.playerPushT - dt);
      const t = item.body.translation();
      const v = item.body.linvel();

      // 检测玩家毛线球是否在顶着小物件：刷新玩家推动标记
      for (const p of players) {
        const bp = p.ball.body.translation();
        const br = p.ball.radius;
        if (Math.hypot(t.x - bp.x, t.z - bp.z) > item.radius + br + 0.12) continue;
        if (Math.abs(t.y - bp.y) > item.halfHeight + br + 0.12) continue;
        item.playerPushT = 1.5;
        break;
      }

      const bottom = t.y - item.halfHeight;
      // 高度感知的支撑面：在桥/桌下方时不会被错误抬到台面上
      const supportY = this.room.supportHeightAt(t.x, t.z, bottom + 0.08);
      const onSurface = bottom <= supportY + 0.07 && v.y > -0.9;

      if (onSurface) {
        // 落在家具或地面上：记录当前支撑面并解除坠落状态，地面上滚动不会再砸晕猫
        item.lastSupportY = supportY;
        item.armed = false;
        if (supportY < cfg.minSourceHeight) item.playerPushT = 0;
      } else if (
        !item.armed &&
        item.playerPushT > 0 &&
        item.lastSupportY >= cfg.minSourceHeight &&
        v.y < -cfg.minFallSpeed
      ) {
        // 被玩家从较高的家具顶面推落并开始下坠：具备砸晕猫的条件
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
        item.playerPushT = 0;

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
