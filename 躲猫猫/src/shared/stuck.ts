/** 毛线球被家具/墙卡住时的检测与自救（单人、服务端共用） */

import RAPIER from '@dimforge/rapier3d-compat';

export interface RescueRoom {
  ballFits(x: number, z: number, r: number): boolean;
  findFreeSpot(x: number, z: number, r: number): { x: number; z: number } | null;
}

/** 是否明显穿进静态碰撞体（超过约 22% 半径；避免滚动贴地/轻压墙面时的误判） */
export function deeplyWedged(world: RAPIER.World, body: RAPIER.RigidBody, radius: number): boolean {
  let wedged = false;
  world.intersectionsWithShape(
    body.translation(),
    { x: 0, y: 0, z: 0, w: 1 },
    new RAPIER.Ball(radius * 0.78),
    (collider) => {
      const parent = collider.parent();
      if (parent && parent.isFixed()) {
        wedged = true;
        return false;
      }
      return true;
    },
    undefined,
    undefined,
    undefined,
    body,
  );
  return wedged;
}

/** 就近找一个能容纳整颗球的空地并挪过去 */
export function rescueToFreeSpot(
  body: RAPIER.RigidBody,
  radius: number,
  room: RescueRoom,
): boolean {
  const p = body.translation();
  const spot = room.findFreeSpot(p.x, p.z, radius + 0.03);
  if (!spot) return false;
  body.setTranslation({ x: spot.x, y: radius + 0.03, z: spot.z }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  return true;
}