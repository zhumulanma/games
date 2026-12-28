export type PushPropKind = 'books' | 'clock' | 'vase' | 'crate' | 'radio';

export interface PushItemDef {
  id: number;
  x: number;
  z: number;
  kind: PushPropKind;
  color: number;
  accent: number;
  /** 半高（用于摆放在家具顶面与碰撞体） */
  hy: number;
  /** 盒状物半宽（X 轴半长），花瓶忽略 */
  hx: number;
  /** 盒状物半深（Z 轴半长），花瓶忽略 */
  hz: number;
  /** 水平碰撞半径：花瓶即圆柱半径，盒状物取最大水平半长，用于砸中判定 */
  radius: number;
  /** 质量（kg）：沉重的小物件，推动缓慢 */
  mass: number;
}

/**
 * 少量摆放在较高家具顶部的沉重小物件（书堆、座钟、花瓶、木箱、老式收音机），
 * 可被玩家缓慢推动，从高处滑落砸中猫可将其撞晕。
 */
export const PUSH_PROP_SPOTS: PushItemDef[] = [
  // 中部抽屉柜（1.2m）：一摞精装厚书（高 0.36m，高于 0.66m 撞晕门槛球的球心）
  { id: 0, x: 11.75, z: 10.94, kind: 'books', color: 0x7a2f3a, accent: 0xe6d8b8, hx: 0.13, hy: 0.18, hz: 0.1, radius: 0.13, mass: 12 },
  // 东北抽屉柜（1.2m）：木壳座钟（高 0.40m）
  { id: 1, x: 17.5, z: 11.38, kind: 'clock', color: 0x6b4426, accent: 0xf1e6c8, hx: 0.09, hy: 0.2, hz: 0.07, radius: 0.09, mass: 11 },
  // 中部书架顶木平台（2.0m）：厚重青瓷花瓶（高 0.44m）
  { id: 2, x: 11.75, z: 8.475, kind: 'vase', color: 0x4f8f8a, accent: 0xe8dcc8, hx: 0.095, hy: 0.22, hz: 0.095, radius: 0.095, mass: 9 },
  // 西侧高柜（2.0m）：带金属包角的木收纳箱（高 0.36m）
  { id: 3, x: 0.8, z: 8.7, kind: 'crate', color: 0xa97844, accent: 0x5e4327, hx: 0.13, hy: 0.18, hz: 0.1, radius: 0.13, mass: 12 },
  // 东北高柜（2.0m）：老式收音机（高 0.36m）
  { id: 4, x: 17.4, z: 13.45, kind: 'radio', color: 0x7d3d2f, accent: 0xd9c6a2, hx: 0.125, hy: 0.18, hz: 0.075, radius: 0.125, mass: 11 },
];

/** 小物件通用物理手感：沉重质量 + 适中摩擦 + 高阻尼 + 低回弹，推动缓慢费力 */
export const PUSH_PROP_PHYSICS = {
  friction: 0.3,
  restitution: 0.06,
  linearDamping: 1.5,
  angularDamping: 2.2,
};
