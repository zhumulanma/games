/** 缠绕挂点 / 玩家缠绕共用的物理约束与视线检测（持续物理步进后调用） */

import RAPIER from '@dimforge/rapier3d-compat';
import type { Vector3 } from './ballPhysics';

/** 挂点绳长约束：只消除沿绳向外的速度，保留切向速度以形成摆动 */
export function applyAnchorConstraint(
  body: RAPIER.RigidBody,
  anchor: Vector3,
  ropeLen: number,
) {
  const p = body.translation();
  let dx = p.x - anchor.x;
  let dy = p.y - anchor.y;
  let dz = p.z - anchor.z;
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

/** 玩家缠绕约束：两球表面间距不超过 maxGap */
export function applyEntangleConstraint(
  bodyA: RAPIER.RigidBody,
  radiusA: number,
  bodyB: RAPIER.RigidBody,
  radiusB: number,
  maxGap: number,
) {
  const pa = bodyA.translation();
  const pb = bodyB.translation();
  let dx = pb.x - pa.x;
  let dy = pb.y - pa.y;
  let dz = pb.z - pa.z;
  const dist = Math.hypot(dx, dy, dz);
  const maxDist = radiusA + radiusB + maxGap;
  if (dist <= maxDist || dist < 1e-4) return;

  const nx = dx / dist;
  const ny = dy / dist;
  const nz = dz / dist;
  const excess = dist - maxDist;

  bodyA.setTranslation(
    { x: pa.x + nx * excess * 0.5, y: pa.y + ny * excess * 0.5, z: pa.z + nz * excess * 0.5 },
    true,
  );
  bodyB.setTranslation(
    { x: pb.x - nx * excess * 0.5, y: pb.y - ny * excess * 0.5, z: pb.z - nz * excess * 0.5 },
    true,
  );

  const va = bodyA.linvel();
  const vb = bodyB.linvel();
  const rel = (vb.x - va.x) * nx + (vb.y - va.y) * ny + (vb.z - va.z) * nz;
  if (rel > 0) {
    const half = rel * 0.5;
    bodyA.setLinvel(
      { x: va.x + nx * half, y: va.y + ny * half, z: va.z + nz * half },
      true,
    );
    bodyB.setLinvel(
      { x: vb.x - nx * half, y: vb.y - ny * half, z: vb.z - nz * half },
      true,
    );
  }
}

/** 从玩家到挂点是否存在遮挡（向挂点靠近 rayMargin 后检测，避免被安装面挡住） */
export function hasLineOfSight(
  world: RAPIER.World,
  from: Vector3,
  to: Vector3,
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
