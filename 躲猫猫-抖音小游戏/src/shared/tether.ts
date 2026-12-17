/** 缠绕挂点的物理约束与视线检测（持续物理步进后调用） */

import RAPIER from '@dimforge/rapier3d-compat';

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** 挂点绳长约束：只消除沿绳向外的速度，保留切向速度以形成摆动 */
export function applyAnchorConstraint(
  body: RAPIER.RigidBody,
  anchor: Point3,
  ropeLen: number,
): void {
  const p = body.translation();
  const dx = p.x - anchor.x;
  const dy = p.y - anchor.y;
  const dz = p.z - anchor.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= ropeLen || dist < 1e-4) return;

  const ux = dx / dist;
  const uy = dy / dist;
  const uz = dz / dist;

  body.setTranslation(
    {
      x: anchor.x + ux * ropeLen,
      y: anchor.y + uy * ropeLen,
      z: anchor.z + uz * ropeLen,
    },
    true,
  );

  const v = body.linvel();
  const vn = v.x * ux + v.y * uy + v.z * uz;
  if (vn > 0) {
    body.setLinvel({ x: v.x - ux * vn, y: v.y - uy * vn, z: v.z - uz * vn }, true);
  }
}

/** 从玩家到挂点是否存在遮挡（向挂点靠近 rayMargin 后检测，避免被安装面挡住） */
export function hasLineOfSight(
  world: RAPIER.World,
  from: Point3,
  to: Point3,
  excludeBody: RAPIER.RigidBody,
  margin: number,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  const maxToi = dist - margin;
  if (maxToi <= 0.02) return true;
  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
  const hit = world.castRay(
    new RAPIER.Ray(from, dir),
    maxToi,
    true,
    undefined,
    undefined,
    undefined,
    excludeBody,
  );
  return hit === null;
}
