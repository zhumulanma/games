import RAPIER from '@dimforge/rapier3d-compat';
import { SOLO } from '../config.solo';
import { PUSH_PROP_PHYSICS, PUSH_PROP_SPOTS, type PushItemDef } from '../shared/pushProps';
import type { RoomPhysics } from '../shared/roomPhysics';
import type { PushPropSnapshot } from '../shared/protocol';
import type { ServerCat } from './cat';

const CAT_HEIGHT = 0.96;
const CAT_CAPSULE_RADIUS = 0.3;

interface ServerPushItem {
  def: PushItemDef;
  body: RAPIER.RigidBody;
  lastSupportY: number;
  armed: boolean;
  /** 玩家最近接触推动后的剩余有效时长（秒）：只有玩家推落的小物件才允许砸晕猫 */
  playerPushT: number;
  hitCd: number;
}

type PushPlayer = { ball: { body: RAPIER.RigidBody; radius: number } };

/** 服务端高处可推动小物件：玩家可滚动推动，从高处坠落砸中猫可将其撞晕 */
export class ServerPushItems {
  private readonly items: ServerPushItem[] = [];

  constructor(physics: RAPIER.World, private readonly room: RoomPhysics) {
    for (const def of PUSH_PROP_SPOTS) {
      const top = room.groundHeightAt(def.x, def.z);
      const y = top + def.hy + 0.004;
      const body = physics.createRigidBody(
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
      physics.createCollider(
        colliderDesc
          .setMass(def.mass)
          .setFriction(PUSH_PROP_PHYSICS.friction)
          .setRestitution(PUSH_PROP_PHYSICS.restitution),
        body,
      );
      this.items.push({ def, body, lastSupportY: top, armed: false, playerPushT: 0, hitCd: 0 });
    }
  }

  update(dt: number, cats: ServerCat[], players: ReadonlyArray<PushPlayer>, onStun?: (cat: ServerCat, wasSleeping: boolean) => void) {
    const cfg = SOLO.pushProps;

    for (const item of this.items) {
      item.hitCd = Math.max(0, item.hitCd - dt);
      item.playerPushT = Math.max(0, item.playerPushT - dt);
      const t = item.body.translation();
      const v = item.body.linvel();

      // 检测玩家毛线球是否在顶着小物件：刷新玩家推动标记
      for (const p of players) {
        const bp = p.ball.body.translation();
        const br = p.ball.radius;
        if (Math.hypot(t.x - bp.x, t.z - bp.z) > item.def.radius + br + 0.12) continue;
        if (Math.abs(t.y - bp.y) > item.def.hy + br + 0.12) continue;
        item.playerPushT = 1.5;
        break;
      }

      const bottom = t.y - item.def.hy;
      const supportY = this.room.supportHeightAt(t.x, t.z, bottom + 0.08);
      const onSurface = bottom <= supportY + 0.07 && v.y > -0.9;

      if (onSurface) {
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
        if (cat.state === 'PLAY') continue;
        const cp = cat.position;
        const dx = t.x - cp.x;
        const dz = t.z - cp.z;
        const reach = CAT_CAPSULE_RADIUS + item.def.radius + 0.12;
        if (Math.hypot(dx, dz) > reach) continue;
        const catTop = cp.y + CAT_HEIGHT;
        if (t.y + item.def.hy < cp.y || t.y - item.def.hy > catTop) continue;
        if (cat.isImmune) {
          item.hitCd = Math.max(item.hitCd, 0.25);
          continue;
        }

        const wasSleeping = cat.isSleeping;
        if (!cat.stun(SOLO.cat.stun.duration)) continue;

        item.armed = false;
        item.hitCd = cfg.hitCooldown;
        item.lastSupportY = 0;
        item.playerPushT = 0;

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
        onStun?.(cat, wasSleeping);
        break;
      }
    }
  }

  snapshots(): PushPropSnapshot[] {
    return this.items.map((item) => {
      const t = item.body.translation();
      const r = item.body.rotation();
      return {
        id: item.def.id,
        x: +t.x.toFixed(3),
        y: +t.y.toFixed(4),
        z: +t.z.toFixed(3),
        qx: +r.x.toFixed(4),
        qy: +r.y.toFixed(4),
        qz: +r.z.toFixed(4),
        qw: +r.w.toFixed(4),
        armed: item.armed,
      };
    });
  }
}
