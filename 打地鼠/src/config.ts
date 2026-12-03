/**
 * 鼠王地牢 · 全局配置
 * 所有可调数值集中在此，便于后续平衡性调整。
 */

export const ROOM = {
  /** 房间内半径 */
  radius: 12,
  /** 地板半径 */
  floorRadius: 11.6,
  /** 水面高度 */
  waterY: -0.12,
  /** 金属地板底面高度（地板厚 0.3，顶面 y=0） */
  floorBottomY: -0.3,
  /** 未开盖区域水下允许的最大高度，避免身体顶穿金属地板 */
  underFloorSwimCapY: -1.75,
  /** 开盖洞口正下方允许的最大上浮高度（半身露头） */
  surfaceSwimCapY: -1.05,
  /** 池底高度 */
  bottomY: -7.2,
  /** 顶部高度 */
  ceilingY: 8.6,
  /** 洞盖数量 */
  holeCount: 6,
  /** 洞口半径 */
  holeRadius: 1.25,
  /** 洞口分布半径 */
  holeRing: 7.4,
  /** 洞盖上限开启角度 */
  lidOpenAngle: 1.95,
  /** 水下开关所在深度 */
  switchY: -1.55,
  /** 桌子数量 */
  tableCount: 4,
  /** 桌子分布半径 */
  tableRing: 6.6,
  /** 柱子分布半径 */
  pillarRing: 4.6,
  /** 撤离区半径 */
  extractRadius: 2.6,
  /** 撤离区相对圆心距离 */
  extractRing: 9.9,
} as const;

export const PLAYER = {
  maxOxygen: 100,
  maxStamina: 100,
  /** 水下氧气消耗 / 秒 */
  oxygenDrain: 2,
  /** 半身露头氧气恢复 / 秒 */
  oxygenSurfaceGain: 15,
  /** 地板上氧气恢复 / 秒 */
  oxygenFloorGain: 8,
  /** 游泳体力消耗 / 秒 */
  staminaSwim: 4,
  /** 奔跑体力消耗 / 秒 */
  staminaRun: 8,
  /** 悬浮体力消耗 / 秒 */
  staminaFloat: 0.5,
  /** 地板静止体力恢复 / 秒 */
  staminaFloorRegen: 3,
  /** 水中基础速度 */
  swimSpeed: 4.6,
  /** 水中冲刺速度（消耗体力更快） */
  swimBoostSpeed: 6.4,
  /** 地板行走速度 */
  runSpeed: 4.2,
  /** 地板奔跑速度 */
  sprintSpeed: 6.6,
  /** 体力耗尽时的速度倍率 */
  exhaustedSpeed: 0.55,
  /** 攀爬上地板耗时 */
  climbTime: 1.2,
  /** 从地板跳入水中耗时 */
  dropTime: 0.75,
  /** 进食耗时 */
  eatTime: 1.5,
  /** 食物恢复体力 */
  foodStamina: 35,
  /** 击晕持续时间 */
  stunTime: 7,
  /** 拖拽速度 */
  dragSpeed: 2.1,
  /** 拖拽体力消耗 / 秒 */
  dragStamina: 3.5,
  /** 交互距离 */
  interactRange: 2.6,
  /** 玩家碰撞半径 */
  bodyRadius: 0.45,
  /** 换气判定：水面以上多少距离内算半身露头 */
  surfaceBand: 1.0,
} as const;

export const BOSS = {
  maxSpeed: 5,
  /** 转身角速度（弧度/秒），约 90°/2s */
  turnRate: Math.PI / 2 / 2,
  /** 大锤前摇 */
  hammerWindup: 1.1,
  /** 大锤攻击范围 */
  hammerRange: 3.1,
  /** 大锤命中角度（半角） */
  hammerArc: Math.PI * 0.42,
  /** 大锤硬直 */
  hammerRecover: 1.4,
  /** 鱼钩蓄力 */
  hookWindup: 0.85,
  /** 鱼钩速度 */
  hookSpeed: 11,
  /** 鱼钩冷却：巡视 / 饥饿 / 狂暴 */
  hookCooldown: [8.5, 6.5, 4.6],
  /** 鱼钩未命中后的回收硬直 */
  hookMissRecover: 1.3,
  /** 鱼钩入水后到目标的垂直下潜速度 */
  hookDiveSpeed: 12,
  /** 挂尾负重每层效果 */
  weightSpeed: 0.08,
  weightTurn: 0.08,
  weightRetract: 0.1,
  maxWeightStacks: 3,
} as const;

export const ROUND = {
  /** 单局时长选项（秒） */
  durations: [
    { label: '标准局 · 10 分钟', seconds: 600 },
    { label: '快速局 · 4 分钟', seconds: 240 },
  ],
  /** 阶段切换比例 */
  phaseRatios: [0.3, 0.7] as const,
  /** 撤离窗口时长（秒） */
  extractWindow: 14,
  /** 撤离区停留时间（秒） */
  extractHold: 1.2,
  /** 食物桌被砸后恢复时间 */
  tableRecover: 60,
  /** 桌子耐久（被大锤波及次数） */
  tableDurability: 3,
  /** 每桌食物数量 */
  foodPerTable: 3,
  /** 绞盘启动所需累计秒数 */
  winchHold: 10,
  /** 绞盘数量 */
  winchCount: 3,
  /** 队友数量（不含玩家） */
  botCount: 3,
} as const;

export const SCORE = {
  extractOrder: [50, 30, 15],
  survivalPer10s: 1,
  lidShare: 5,
  dragRescue: 25,
  blockHook: 40,
  winchContribution: 20,
  rescuedSelf: 5,
} as const;

export const PHASE_NAMES = ['鼠王巡视', '饥饿期', '逃生狂暴期', '最后撤离'] as const;

export type PhaseIndex = 0 | 1 | 2 | 3;
