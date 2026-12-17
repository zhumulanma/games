/** 家具与墙壁上的可缠绕挂点（场景渲染与技能判定共用同一份数据） */

export type AnchorKind = 'wallLamp' | 'hook' | 'nail';

export interface AnchorDef {
  id: number;
  kind: AnchorKind;
  /** 缠绕判定与悬挂点坐标 */
  x: number;
  y: number;
  z: number;
  /** 安装面位置，用于生成灯具连杆 / 挂钩底座 */
  mx: number;
  my: number;
  mz: number;
}

/**
 * 仅保留服务上高路线的高位挂点：
 * - 四角壁灯（2.18 m）
 * - 抽屉柜与高柜上方的新增高位挂钩
 * 低处（壁钉、家具侧矮钩、墙面矮钩）无法帮助玩家上到家具顶部，已全部移除。
 */
export const ANCHORS: AnchorDef[] = [
  // 壁灯连杆（高处）
  { id: 1, kind: 'wallLamp', mx: 4.6, my: 2.25, mz: 0.0, x: 4.6, y: 2.18, z: 0.42 },
  { id: 2, kind: 'wallLamp', mx: 12.3, my: 2.25, mz: 14.0, x: 12.3, y: 2.18, z: 13.58 },
  // 西墙壁灯：位于西侧抽屉柜正上方，作为上柜挂点
  { id: 3, kind: 'wallLamp', mx: 0.0, my: 2.25, mz: 11.2, x: 0.42, y: 2.18, z: 11.2 },
  { id: 4, kind: 'wallLamp', mx: 18.0, my: 2.25, mz: 2.4, x: 17.58, y: 2.18, z: 2.4 },

  // 西侧高柜上方高位挂钩
  { id: 15, kind: 'hook', mx: 0.0, my: 2.75, mz: 8.7, x: 0.42, y: 2.68, z: 8.7 },
  // 东北抽屉柜上方挂钩（东墙）
  { id: 16, kind: 'hook', mx: 18.0, my: 2.25, mz: 11.35, x: 17.58, y: 2.18, z: 11.35 },
  // 东北高柜上方高位挂钩（北墙）
  { id: 17, kind: 'hook', mx: 17.4, my: 2.75, mz: 14.0, x: 17.4, y: 2.68, z: 13.58 },
];

export function getAnchor(id: number): AnchorDef | undefined {
  return ANCHORS.find((a) => a.id === id);
}

export function anchorName(a: AnchorDef): string {
  if (a.kind === 'wallLamp') return '壁灯挂点';
  if (a.kind === 'hook') return '挂钩';
  return '钉子';
}
