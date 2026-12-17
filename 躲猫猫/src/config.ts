/**
 * 全部可调数值集中在这里。
 */

export const CONFIG = {
  world: {
    width: 18,
    depth: 14,
    wallHeight: 3,
    gravity: -9.81,
    /** 可站立平台最高高度（高柜 2.0 m + 余量，仍低于 3 m 墙高） */
    maxSurfaceHeight: 2.2,
  },

  ball: {
    /** 初始毛线长度，全员一致 */
    startYarn: 6,
    /** 初始拆成几根，便于按“根”结算损失 */
    startStrands: 6,
    /** 直径 = baseDiameter × ∛(L / startYarn)，按体积增长，初始 0.30 m */
    baseDiameter: 0.3,
    minDiameter: 0.12,
    maxDiameter: 1.1,
    /** 贴地最大加速度 */
    accel: 16,
    /** 空中操控系数 */
    airControl: 0.3,
    /** 线性阻尼，负责松手后的自然减速 */
    linearDamping: 0.55,
  },

  yarn: {
    minLen: 1.5,
    maxLen: 5,
    /** 初始/刷新数量按玩家人数计算 */
    initialPerPlayer: 7,
    initialMin: 8,
    respawnPerPlayer: 0.8,
    respawnMinCount: 1,
    max: 42,
    respawnMin: 10,
    respawnMax: 13,
    /** 刷在家具顶面的概率与占比上限 */
    platformChance: 0.25,
    platformMaxRatio: 0.3,
    /** 按平台层级加权刷新，高处更值得冒险 */
    platformWeights: { low: 1, mid: 1.5, high: 2.2 },
    windRange: 0.95,
  },

  /** 定时事件 */
  events: {
    yarnRainFirst: 120,
    yarnRainInterval: 45,
    yarnRainPerPlayer: 2,
  },

  skills: {
    tighten: { cast: 1.2, cd: 3 },
    /** 放松按住即生效，不读条无冷却 */
    relax: { cast: 0, cd: 0 },
    /** 缠绕玩家时，需要比对方直径大至少 0.5 m 才能抢走末根毛线 */
    wind: { cast: 1.5, cd: 0.4, playerRange: 1.35, stealGap: 0.5 },
    cut: { cast: 0.4, cd: 6 },
  },

  /** 玩家之间缠绕时的限制 */
  entangle: {
    /** 两球表面的最大间距（m） */
    maxGap: 1,
    /** 缠绕中滚动速度倍率 */
    moveScale: 0.45,
  },

  /** 缠绕挂点 */
  anchor: {
    /** 收放线速度（m/s）：按住缩紧拉近与按住放松拉开使用同一速度 */
    ropeSpeed: 1.4,
    /** 绳长下限在球半径基础上额外保留的距离 */
    minRopeMargin: 0.25,
    /** 悬空摆动时的空中操控倍率 */
    swingAirControl: 0.8,
    /** 视线检测向挂点靠近时忽略的距离，避免被安装面挡住 */
    rayMargin: 0.12,
  },

  /** 露出线头 */
  exposure: {
    impactSpeed: 2.5,
    impactDrop: 0.45,
    impactChance: 0.4,
    overspeedRatio: 1.15,
    overspeedChance: 0.5,
    rollCooldown: 0.7,
    /** 缠绕进行中移动速度倍率 */
    castingMoveScale: 0.45,
  },

  cat: {
    fov: 100,
    sight: 8,
    /** 猫能看见高处目标的最大脚底高度差（墙高以内均可看见，仍受射线遮挡） */
    sightHeight: 2.4,
    /** 扑击与抓取允许的最大高度差 */
    catchHeight: 0.9,
    /** 跳跃：最大上跳高度、最大水平跨度、起跳蓄力/腾空时长、抛物线额外高度与冷却 */
    jumpHeight: 1.4,
    jumpRange: 1.8,
    jumpWindup: 0.2,
    jumpDur: 0.55,
    jumpPeak: 0.35,
    jumpCd: 0.8,
    /** 落点距平台边缘的内缩距离与落点上方所需净空 */
    landingInset: 0.25,
    jumpClearance: 0.85,
    patrolSpeed: 1.7,
    /** 略低于小球极速，给小体型玩家留出拉扯空间 */
    chaseSpeed: 4.0,
    patrolMin: 1.5,
    patrolMax: 3,
    pounceRange: 2.8,
    pounceWindup: 0.75,
    pounceDash: 0.45,
    pounceDist: 2.6,
    pounceCd: 3.2,
    /** 扑空后原地懊恼/舔爪的时间，给玩家逃跑窗口 */
    pounceRecover: 1.1,
    catchRadius: 0.62,
    playDuration: 2.5,
    /** 抓玩一次后撤离，并在拉开距离前忽略该玩家 */
    retreatSpeed: 2.2,
    boredDistance: 4,
    boredDuration: 4.5,
    /** 抓玩结束后，至少忽略该玩家这么久（秒） */
    boredCooldown: 9,
    /** 被猫抓住时有几率露出线头 */
    exposeChance: 0.35,
    /** 被抓时露出线头 / 未露出线头分别损失的毛线根数 */
    stealExposedMin: 1,
    stealExposedMax: 3,
    stealNormalMin: 0,
    stealNormalMax: 1,
    loseRadius: 1.2,
    /** 寻路网格与猫的横向体积 */
    navCell: 0.35,
    agentRadius: 0.31,
    /** 追击时重算路径的间隔 */
    repathInterval: 0.3,
    /** 原地卡住多久后放弃当前路径 */
    stuckLimit: 0.6,
  },

  match: {
    duration: 300,
    tieTolerance: 0.05,
    impactKnockSpeed: 2.6,
    /** 大球高速撞小球时抢线的判定 */
    bumpSpeed: 2.0,
    bumpRatio: 1.15,
    bumpCooldown: 1.6,
  },
};

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1));

/** 毛线长度 → 毛线球直径（m）：按体积的立方根增长，前期不会迅速膨胀 */
export function diameterFromYarn(yarn: number): number {
  const raw = CONFIG.ball.baseDiameter * Math.cbrt(Math.max(yarn, 0) / CONFIG.ball.startYarn);
  return clamp(raw, CONFIG.ball.minDiameter, CONFIG.ball.maxDiameter);
}

/** 直径 → 最大速度（越大越慢） */
export function maxSpeedOf(diameter: number): number {
  return 4.2 * Math.pow(diameter / CONFIG.ball.baseDiameter, -0.3);
}
