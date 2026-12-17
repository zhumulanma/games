/** 新增垂直场景布局（家具 / 水平木板桥 / 斜木板），单机渲染与服务端碰撞共用同一份坐标 */

export type Facing = 'north' | 'south' | 'east' | 'west';
export type FurnitureKind = 'drawer' | 'tallCabinet';

export interface FurnitureDef {
  id: string;
  kind: FurnitureKind;
  /** 占地中心 */
  x: number;
  z: number;
  /** x 方向宽、z 方向深、高度 h，底面贴地 */
  w: number;
  d: number;
  h: number;
  facing: Facing;
  color: number;
  trim: number;
}

export interface BridgeDef {
  id: string;
  x: number;
  z: number;
  sx: number;
  sz: number;
  /** 顶面高度 */
  top: number;
  color: number;
  yarnAllowed: boolean;
}

export interface RampDef {
  id: string;
  lowX: number;
  lowY: number;
  lowZ: number;
  dirX: number;
  dirZ: number;
  angleDeg: number;
  /** 垂直抬升高度 */
  height: number;
  width: number;
  color: number;
}

const deg = (rad: number) => (rad * 180) / Math.PI;
const rampAngle = (rise: number, run: number) => deg(Math.atan2(rise, run));

const WOOD_BOARD = 0x8d6742;

/** 中台抽屉柜（1.2 m）与高台高柜（2.0 m） */
export const NEW_FURNITURE: FurnitureDef[] = [
  {
    id: 'drawer-west',
    kind: 'drawer',
    x: 0.8,
    z: 11.2,
    w: 0.8,
    d: 0.7,
    h: 1.2,
    facing: 'east',
    color: 0x9a6f45,
    trim: 0x7a5334,
  },
  {
    id: 'tall-west',
    kind: 'tallCabinet',
    x: 0.8,
    z: 8.7,
    w: 0.8,
    d: 1.4,
    h: 2.0,
    facing: 'east',
    color: 0x6b4a33,
    trim: 0x543a28,
  },
  {
    id: 'drawer-northeast',
    kind: 'drawer',
    x: 17.5,
    z: 11.365,
    w: 0.8,
    d: 0.7,
    h: 1.2,
    facing: 'west',
    color: 0x9a6f45,
    trim: 0x7a5334,
  },
  {
    id: 'tall-northeast',
    kind: 'tallCabinet',
    x: 17.4,
    z: 13.45,
    w: 1.0,
    d: 0.7,
    h: 2.0,
    facing: 'south',
    color: 0x6b4a33,
    trim: 0x543a28,
  },
  {
    id: 'drawer-center',
    kind: 'drawer',
    x: 11.75,
    z: 10.935,
    w: 0.8,
    d: 0.7,
    h: 1.2,
    facing: 'east',
    color: 0x9a6f45,
    trim: 0x7a5334,
  },
];

/** 水平木板桥：连接等高家具顶面；短桥不刷新毛线，中部平台可以刷新 */
export const BRIDGES: BridgeDef[] = [
  // 西侧：高柜 → 西墙书架
  { id: 'bridge-west', x: 0.8, z: 7.9, sx: 0.8, sz: 0.42, top: 2.005, color: WOOD_BOARD, yarnAllowed: false },
  // 东北：北墙书架 → 高柜
  { id: 'bridge-northeast', x: 16.45, z: 13.55, sx: 1.1, sz: 0.8, top: 2.005, color: WOOD_BOARD, yarnAllowed: false },
  // 中部：铺在双书架之间，同时作为上高坡板的落点平台
  { id: 'deck-center', x: 11.75, z: 8.475, sx: 0.8, sz: 1.45, top: 2.005, color: WOOD_BOARD, yarnAllowed: true },
];

export const RAMPS: RampDef[] = [
  // 中部：地面 → 抽屉柜（顶面 1.2 m），30° 长斜板
  {
    id: 'ramp-center-ground',
    lowX: 11.75,
    lowY: 0,
    lowZ: 11.285 + 1.2 / Math.tan(Math.PI / 6),
    dirX: 0,
    dirZ: -1,
    angleDeg: 30,
    height: 1.2,
    width: 0.8,
    color: WOOD_BOARD,
  },
  // 西侧：抽屉柜（1.2 m）→ 高柜（2.0 m）
  {
    id: 'ramp-west',
    lowX: 0.8,
    lowY: 1.2,
    lowZ: 10.85,
    dirX: 0,
    dirZ: -1,
    angleDeg: rampAngle(0.8, 1.45),
    height: 0.8,
    width: 0.8,
    color: WOOD_BOARD,
  },
  // 东北：抽屉柜（1.2 m）→ 高柜（2.0 m）
  {
    id: 'ramp-northeast',
    lowX: 17.5,
    lowY: 1.2,
    lowZ: 11.715,
    dirX: 0,
    dirZ: 1,
    angleDeg: rampAngle(0.8, 1.385),
    height: 0.8,
    width: 0.8,
    color: WOOD_BOARD,
  },
  // 中部：抽屉柜（1.2 m）→ 双书架顶木平台（2.0 m）
  {
    id: 'ramp-center-upper',
    lowX: 11.75,
    lowY: 1.2,
    lowZ: 10.585,
    dirX: 0,
    dirZ: -1,
    angleDeg: rampAngle(0.8, 1.385),
    height: 0.8,
    width: 0.8,
    color: WOOD_BOARD,
  },
];
