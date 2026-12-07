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
  staminaSwim: 5.5,
  /** 奔跑体力消耗 / 秒 */
  staminaRun: 10,
  /** 悬浮体力消耗 / 秒 */
  staminaFloat: 0.8,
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
  foodStamina: 22,
  /** 医生救治耗时 */
  healTime: 2,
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
  maxSpeed: 6.4,
  /** 转身角速度（弧度/秒），约 90°/1.5s */
  turnRate: 1.05,
  /** 大锤前摇 */
  hammerWindup: 1.1,
  /** 大锤攻击范围 */
  hammerRange: 3.1,
  /** 大锤命中角度（半角） */
  hammerArc: Math.PI * 0.42,
  /** 大锤硬直 */
  hammerRecover: 1.4,
  /** 大锤下砸阶段总时长 */
  hammerStrikeTime: 0.42,
  /** 从最高点砸到地面的时间（之后短暂按地停顿） */
  hammerImpactTime: 0.22,
  /** 鱼钩蓄力 */
  hookWindup: 0.85,
  /** 鱼钩最小射程：只有超出该距离的目标才会甩钩，近处改用大锤 */
  hookMinRange: 7,
  /** 鱼钩速度 */
  hookSpeed: 11,
  /** 鱼钩冷却：巡视 / 饥饿 / 狂暴 */
  hookCooldown: [8.5, 6.5, 4.6],
  /** 鱼钩未命中后的回收硬直 */
  hookMissRecover: 1.3,
  /** 鱼钩入水后到目标的垂直下潜速度 */
  hookDiveSpeed: 12,
  /** 被拖到鼠王身边后的僵直时间（期间无法移动） */
  hookControlDelay: 0.8,
  /** 野蛮冲撞：蓄力时间 */
  chargeWindup: 0.6,
  /** 野蛮冲撞：冲刺速度 */
  chargeSpeed: 12.5,
  /** 野蛮冲撞：最远冲刺距离 */
  chargeRange: 14,
  /** 野蛮冲撞：结束硬直 */
  chargeRecover: 0.9,
  /** 野蛮冲撞：成功撞中主目标后的缩短硬直，便于接上大锤 */
  chargeHitRecover: 0.4,
  /** 野蛮冲撞：冷却时间 */
  chargeCooldown: 20,
  /** 野蛮冲撞：碰撞判定半径 */
  chargeHitRadius: 1.35,
  /** 大锤落下前留给被控制玩家的躲避时间 */
  hammerDodgeWindow: 0.3,
  /** 暴怒一级：连续无减员达到该时间触发 */
  enrageNoDeathTime: 60,
  /** 暴怒二级：再次连续无减员达到该时间触发 */
  enrageNoDeathTime2: 45,
  /** 暴怒：每级移速加成 */
  enrageSpeedBonus: 0.15,
  /** 暴怒：每级转身速度加成 */
  enrageTurnBonus: 0.08,
  /** 暴怒：每级攻击速度加成 */
  enrageAttackBonus: 0.2,
  /** 暴怒等级上限 */
  enrageMaxLevel: 2,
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
  heal: 30,
  blockHook: 40,
  winchContribution: 20,
  rescuedSelf: 5,
} as const;

export const PHASE_NAMES = ['鼠王巡视', '饥饿期', '逃生狂暴期', '最后撤离'] as const;

export type PhaseIndex = 0 | 1 | 2 | 3;

export type RoleId = 'diver' | 'mechanic' | 'doctor' | 'cook';

export interface RoleDef {
  id: RoleId;
  name: string;
  color: number;
  /** 一句话职业特性，显示在选人界面与 HUD */
  perk: string;
  /** 氧气消耗倍率 */
  oxygen: number;
  /** 游泳速度倍率 */
  swim: number;
  /** 开关速度倍率 */
  switch: number;
  /** 绞盘速度倍率 */
  winch: number;
  /** 被鱼钩锁定时的蓄力时长倍率 */
  hookWindup: number;
  /** 被鱼钩锁定时的钩速倍率 */
  hookSpeed: number;
  /** 食物恢复倍率 */
  food: number;
  /** 进食耗时倍率 */
  eat: number;
  /** 进食声响倍率 */
  noise: number;
}

export const ROLE_LIST: RoleDef[] = [
  {
    id: 'diver',
    name: '潜水员',
    color: 0x5cc9e6,
    perk: '氧气消耗 -28%，游泳速度 +10% · Q 闭气冲刺',
    oxygen: 0.72,
    swim: 1.1,
    switch: 1,
    winch: 1,
    hookWindup: 1,
    hookSpeed: 1,
    food: 1,
    eat: 1,
    noise: 1,
  },
  {
    id: 'mechanic',
    name: '机修工',
    color: 0xf0a33c,
    perk: '开盖快 60%，绞盘快 40% · Q 应急开合',
    oxygen: 1,
    swim: 1,
    switch: 1.6,
    winch: 1.4,
    hookWindup: 1,
    hookSpeed: 1,
    food: 1,
    eat: 1,
    noise: 1,
  },
  {
    id: 'doctor',
    name: '医生',
    color: 0x6fe0a8,
    perk: '长按 E 救治队友 · Q 急救针',
    oxygen: 1,
    swim: 1,
    switch: 1,
    winch: 1,
    hookWindup: 1,
    hookSpeed: 1,
    food: 1,
    eat: 1,
    noise: 1,
  },
  {
    id: 'cook',
    name: '厨师',
    color: 0xe6d36a,
    perk: '食物 +60%，进食快 32%，声响 -55% · Q 投掷诱饵',
    oxygen: 1,
    swim: 1,
    switch: 1,
    winch: 1,
    hookWindup: 1,
    hookSpeed: 1,
    food: 1.6,
    eat: 0.68,
    noise: 0.45,
  },
];

export const ROLES = Object.fromEntries(ROLE_LIST.map((r) => [r.id, r])) as Record<RoleId, RoleDef>;

export type SkillId = 'breathDash' | 'quickLid' | 'firstAid' | 'bait';

export interface SkillDef {
  id: SkillId;
  name: string;
  desc: string;
  /** 冷却时间（秒） */
  cooldown: number;
  /** 激活消耗体力 */
  staminaCost: number;
  /** 激活消耗氧气 */
  oxygenCost: number;
  /** 持续时间（秒），0 表示瞬发 */
  duration: number;
  /** 持续期间的移动速度倍率 */
  speedMult: number;
}

export const SKILLS: Record<RoleId, SkillDef> = {
  diver: {
    id: 'breathDash',
    name: '闭气冲刺',
    desc: '消耗大量氧气与体力，短时间大幅加速',
    cooldown: 25,
    staminaCost: 30,
    oxygenCost: 15,
    duration: 1.4,
    speedMult: 1.5,
  },
  mechanic: {
    id: 'quickLid',
    name: '应急开合',
    desc: '瞬间切换最近洞盖，抢呼吸或封钩线',
    cooldown: 20,
    staminaCost: 20,
    oxygenCost: 0,
    duration: 0,
    speedMult: 1,
  },
  doctor: {
    id: 'firstAid',
    name: '急救针',
    desc: '瞬间救治附近被击晕的队友',
    cooldown: 30,
    staminaCost: 25,
    oxygenCost: 0,
    duration: 0,
    speedMult: 1,
  },
  cook: {
    id: 'bait',
    name: '投掷诱饵',
    desc: '投出诱饵吸引鼠王调查 3 秒',
    cooldown: 25,
    staminaCost: 15,
    oxygenCost: 0,
    duration: 0,
    speedMult: 1,
  },
};

export type DifficultyId = 'easy' | 'hard' | 'insane';

export interface DifficultyDef {
  id: DifficultyId;
  name: string;
  desc: string;
  /** 鼠王移动速度倍率 */
  bossSpeed: number;
  /** 鼠王转身速度倍率 */
  bossTurn: number;
  /** 鼠王攻击速度倍率（越大前摇/冷却越短） */
  bossAttack: number;
  /** 鱼钩飞行速度倍率 */
  bossHookSpeed: number;
  /** 玩家氧气与体力消耗倍率 */
  playerDrain: number;
  /** 暴怒触发时间倍率（越大越晚） */
  enrageTimeScale: number;
  /** 击晕后未获救治的存活时间（秒） */
  stunTime: number;
  /** 野蛮冲撞冷却倍率（越小越快） */
  chargeCooldownScale: number;
  /** 触发野蛮冲撞所需的连续未命中次数 */
  chargeMissThreshold: number;
  /** 冲撞沿途击倒僵直时间（秒） */
  chargeKnockdown: number;
  /** 冲撞命中主目标时是否附带范围震地 */
  chargeImpactShock: boolean;
  /** 鱼钩预判提前量（秒），0 表示不预判 */
  hookLead: number;
}

export const DIFFICULTIES: DifficultyDef[] = [
  {
    id: 'easy',
    name: '简单',
    desc: '鼠王迟缓 · 消耗 -20%',
    bossSpeed: 0.84,
    bossTurn: 0.85,
    bossAttack: 0.8,
    bossHookSpeed: 0.9,
    playerDrain: 0.8,
    enrageTimeScale: 1.25,
    stunTime: 8,
    chargeCooldownScale: 1,
    chargeMissThreshold: 3,
    chargeKnockdown: 1,
    chargeImpactShock: false,
    hookLead: 0,
  },
  {
    id: 'hard',
    name: '困难',
    desc: '标准鼠王 · 标准消耗',
    bossSpeed: 1,
    bossTurn: 1,
    bossAttack: 1,
    bossHookSpeed: 1,
    playerDrain: 1,
    enrageTimeScale: 1,
    stunTime: 8,
    chargeCooldownScale: 1,
    chargeMissThreshold: 3,
    chargeKnockdown: 1,
    chargeImpactShock: false,
    hookLead: 0,
  },
  {
    id: 'insane',
    name: '疯狂',
    desc: '救援窗口 6 秒 · 冲撞更频繁 · 钩子预判',
    bossSpeed: 1.22,
    bossTurn: 1.3,
    bossAttack: 1.4,
    bossHookSpeed: 1.4,
    playerDrain: 1.35,
    enrageTimeScale: 0.8,
    stunTime: 6,
    chargeCooldownScale: 0.7,
    chargeMissThreshold: 2,
    chargeKnockdown: 1.8,
    chargeImpactShock: true,
    hookLead: 0.45,
  },
];
