/**
 * 全部可调数值集中在这里。
 * 默认值为「普通」难度，可通过 setDifficulty 切换简单/普通/困难预设。
 */

export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: '简单',
  normal: '普通',
  hard: '困难',
};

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
    /** 初始毛线长度 */
    startYarn: 6,
    /** 初始拆成几根，便于按“根”结算损失 */
    startStrands: 6,
    /** 初始直径 */
    baseDiameter: 0.34,
    minDiameter: 0.12,
    maxDiameter: 1.05,
    /** 饱和成长曲线的尺度：约 66m 总毛线才达到撞晕门槛 */
    growthYarn: 100,
    /** 贴地最大加速度 */
    accel: 16,
    /** 空中操控系数 */
    airControl: 0.3,
    /** 线性阻尼，负责松手后的自然减速 */
    linearDamping: 0.55,
  },

  yarn: {
    minLen: 1.2,
    maxLen: 3.5,
    /** 单机初始毛线团数量 */
    initial: 7,
    /** 每次补充数量 */
    respawnCount: 1,
    /** 补充间隔（秒） */
    respawnMin: 15,
    respawnMax: 22,
    max: 9,
    /** 刷在家具顶面的概率与占比上限 */
    platformChance: 0.2,
    platformMaxRatio: 0.3,
    /** 按平台层级加权刷新，高处更值得冒险 */
    platformWeights: { low: 1, mid: 1.5, high: 2.2 },
    windRange: 0.95,
  },

  /** 高处的可推动小物件：推落后砸中猫可将其撞晕，不刷新 */
  pushProps: {
    /** 只有从未低于这个高度的家具顶面滑落，才算“从高处坠落”（米） */
    minSourceHeight: 1.1,
    /** 判定开始坠落所需的最小下落速度（m/s） */
    minFallSpeed: 0.25,
    /** 砸中猫后的弹开速度与冷却 */
    bounceUp: 2.2,
    bounceSide: 1.2,
    hitCooldown: 0.5,
  },

  /** 玩家雷达 */
  radar: {
    /** 雷达探测半径（米）：只有进入范围的猫才显示为红点 */
    range: 7,
    /** 靠近墙体时该墙面淡出的触发距离（米） */
    wallCutawayMargin: 0.75,
  },

  /** 定时事件 */
  events: {
    yarnRainFirst: 110,
    yarnRainInterval: 75,
    yarnRainCount: 1,
  },

  skills: {
    tighten: { cast: 1.2, cd: 3 },
    /** 放松按住即生效，不读条无冷却 */
    relax: { cast: 0, cd: 0 },
    /** 缠绕只对毛线与挂点生效 */
    wind: { cast: 1.5, cd: 0.4 },
    cut: { cast: 0.4, cd: 6 },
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
    /** 读条进行中移动速度倍率 */
    castingMoveScale: 0.45,
  },

  cat: {
    fov: 98,
    sight: 5.0,
    /** 猫能看见高处目标的最大脚底高度差（墙高以内均可看见，仍受射线遮挡） */
    sightHeight: 2.4,
    /** 丢失玩家视线多久后放弃追击 */
    loseTime: 1.8,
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
    patrolSpeed: 1.6,
    /** 略慢于玩家基础极速，给玩家直线拉开距离的空间，但扑击与包抄仍有威胁 */
    chaseSpeed: 3.95,
    patrolMin: 1.5,
    patrolMax: 3,
    pounceRange: 2.8,
    pounceWindup: 0.65,
    pounceDash: 0.45,
    pounceDist: 2.6,
    pounceCd: 2.6,
    /** 扑空后原地懊恼/舔爪的时间，给玩家逃跑窗口 */
    pounceRecover: 0.85,
    catchRadius: 0.64,
    playDuration: 2.1,
    /** 抓玩一次后撤离，并在拉开距离前忽略该玩家 */
    retreatSpeed: 2.4,
    boredDistance: 4.0,
    boredDuration: 3.5,
    /** 抓玩结束后，至少厌烦地忽略该玩家这么久（秒） */
    boredCooldown: 7,
    /** 被猫抓住时有几率露出线头 */
    exposeChance: 0.5,
    /** 被抓时露出线头 / 未露出线头分别损失的毛线根数 */
    stealExposedMin: 2,
    stealExposedMax: 3,
    stealNormalMin: 1,
    stealNormalMax: 1,
    loseRadius: 1.2,
    /** 寻路网格与猫的横向体积 */
    navCell: 0.35,
    agentRadius: 0.31,
    bodyRadius: 0.42,
    /** 多猫之间的最小间距 */
    minSeparation: 0.85,
    /** 追击时重算路径的间隔 */
    repathInterval: 0.3,
    /** 原地卡住多久后放弃当前路径 */
    stuckLimit: 0.6,

    /** 滚动噪音：贴地速度越快，动静半径越大 */
    noise: {
      quietSpeed: 0.95,
      maxSpeed: 4.0,
      maxRadius: 7.5,
      /** 睡眠猫的惊醒半径占噪音半径的比例 */
      wakeRadiusScale: 0.9,
      /** 在惊醒范围内持续超速多久才会吵醒猫 */
      wakeDelay: 0.25,
    },

    /** 疲劳：玩累了就回窝睡觉 */
    fatigue: {
      max: 100,
      startMin: 28,
      startMax: 50,
      patrolGain: 0.8,
      investigateGain: 1.8,
      chaseGain: 1.6,
      retreatGain: 0.6,
      sleepMin: 12,
      sleepMax: 16,
      wakeFatigue: 15,
    },

    investigateSpeed: 2.3,
    investigateArrive: 0.75,
    investigateLookTime: 2.0,
    restSpeed: 2.0,
    restArrive: 0.35,
    /** 被吵醒后的短暂警觉时间，期间不会立刻抓人 */
    wakeGrace: 0.5,

    /** 玩家长到可撞晕体型后，猫主动躲避滚动路径 */
    dodgeSpeed: 3.6,
    dodgeTime: 0.45,
    /** 预测毛线球未来多久内的滚动路径（秒） */
    dodgeLookahead: 1.0,
    /** 躲避时在球体+猫体半径之外额外保留的横向余量 */
    dodgeClearance: 0.55,
    /** 大球靠近到球体半径之外多远时，猫开始保持距离（米） */
    dodgeProximity: 1.2,

    /** 滚动撞晕 */
    stun: {
      diameter: 0.66,
      minSpeed: 2.0,
      duration: 10,
      /** 眩晕结束后的短暂免疫 */
      immuneAfter: 1.0,
      /** 玩家连续撞晕判定的间隔 */
      hitCooldown: 0.4,
      /** 撞晕后玩家被弹开的速度 */
      bounce: 1.4,
    },
  },

  match: {
    /** 撞倒拖把所需的速度 */
    knockSpeed: 2.6,
  },
};

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

/** 普通难度基准快照，切换难度时用于还原 */
const BASE_SNAPSHOT = JSON.stringify(CONFIG);

const DIFFICULTY_OVERRIDES: Record<Exclude<Difficulty, 'normal'>, DeepPartial<typeof CONFIG>> = {
  easy: {
    ball: { growthYarn: 95 },
    yarn: { initial: 8, respawnMin: 12, respawnMax: 18, max: 10 },
    events: { yarnRainFirst: 90, yarnRainInterval: 60, yarnRainCount: 2 },
    cat: {
      fov: 90,
      sight: 4.8,
      loseTime: 1.6,
      patrolSpeed: 1.5,
      chaseSpeed: 3.8,
      pounceRange: 2.8,
      pounceWindup: 0.7,
      pounceDash: 0.45,
      pounceDist: 2.6,
      pounceCd: 2.8,
      pounceRecover: 0.9,
      catchRadius: 0.62,
      playDuration: 2.0,
      retreatSpeed: 2.2,
      boredDistance: 4,
      boredDuration: 4.5,
      boredCooldown: 10,
      exposeChance: 0.35,
      stealExposedMin: 1,
      stealExposedMax: 2,
      stealNormalMin: 0,
      stealNormalMax: 1,
      noise: {
        quietSpeed: 1.0,
        maxSpeed: 4.0,
        maxRadius: 7,
        wakeRadiusScale: 0.85,
        wakeDelay: 0.25,
      },
      fatigue: {
        startMin: 30,
        startMax: 55,
        patrolGain: 1.0,
        investigateGain: 2.0,
        chaseGain: 2.2,
        retreatGain: 0.8,
        sleepMin: 15,
        sleepMax: 20,
        wakeFatigue: 18,
      },
      investigateSpeed: 2.2,
      investigateLookTime: 2.2,
      restSpeed: 1.9,
      wakeGrace: 0.5,
      dodgeSpeed: 3.4,
      dodgeLookahead: 0.9,
      dodgeClearance: 0.55,
      dodgeProximity: 1.2,
      stun: { duration: 11 },
    },
  },
  hard: {
    ball: { growthYarn: 110 },
    yarn: { initial: 5, respawnMin: 20, respawnMax: 28, max: 7 },
    events: { yarnRainFirst: 150, yarnRainInterval: 100, yarnRainCount: 1 },
    cat: {
      fov: 108,
      sight: 5.8,
      loseTime: 2.4,
      patrolSpeed: 1.8,
      chaseSpeed: 4.4,
      pounceRange: 3.0,
      pounceWindup: 0.55,
      pounceDash: 0.43,
      pounceDist: 2.8,
      pounceCd: 2.0,
      pounceRecover: 0.7,
      catchRadius: 0.68,
      playDuration: 2.4,
      retreatSpeed: 2.5,
      boredDistance: 4.5,
      boredDuration: 3.0,
      boredCooldown: 5,
      exposeChance: 0.55,
      stealExposedMin: 2,
      stealExposedMax: 3,
      stealNormalMin: 1,
      stealNormalMax: 1,
      noise: {
        quietSpeed: 0.8,
        maxSpeed: 3.8,
        maxRadius: 9.0,
        wakeRadiusScale: 1.0,
        wakeDelay: 0.2,
      },
      fatigue: {
        startMin: 20,
        startMax: 38,
        patrolGain: 0.75,
        investigateGain: 1.5,
        chaseGain: 1.3,
        retreatGain: 0.55,
        sleepMin: 10,
        sleepMax: 13,
        wakeFatigue: 12,
      },
      investigateSpeed: 2.6,
      investigateLookTime: 1.8,
      restSpeed: 2.1,
      wakeGrace: 0.4,
      dodgeSpeed: 3.9,
      dodgeLookahead: 1.15,
      dodgeClearance: 0.62,
      dodgeProximity: 1.35,
      stun: { duration: 9 },
    },
  },
};

let currentDifficulty: Difficulty = 'normal';

export function getDifficulty(): Difficulty {
  return currentDifficulty;
}

function assignDeep(target: Record<string, any>, source: Record<string, any>) {
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      assignDeep(target[key], value);
    } else {
      target[key] = value;
    }
  }
}

/** 切换难度：先把 CONFIG 还原到普通基准，再叠加对应预设 */
export function setDifficulty(level: Difficulty) {
  currentDifficulty = level;
  assignDeep(CONFIG as Record<string, any>, JSON.parse(BASE_SNAPSHOT));
  const overrides = DIFFICULTY_OVERRIDES[level as Exclude<Difficulty, 'normal'>];
  if (overrides) assignDeep(CONFIG as Record<string, any>, overrides as Record<string, any>);
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1));

/** 毛线长度 → 毛线球直径（m）：饱和成长，前期增长明显，后期逐渐接近上限 */
export function diameterFromYarn(yarn: number): number {
  const { startYarn, baseDiameter, maxDiameter, minDiameter, growthYarn } = CONFIG.ball;
  if (yarn <= 0) return minDiameter;
  const extra = Math.max(0, yarn - startYarn);
  const raw = baseDiameter + (maxDiameter - baseDiameter) * (1 - Math.exp(-extra / growthYarn));
  return clamp(raw, minDiameter, maxDiameter);
}

/** 直径 → 最大速度（越大越慢） */
export function maxSpeedOf(diameter: number): number {
  return 4.2 * Math.pow(Math.max(diameter, CONFIG.ball.minDiameter) / CONFIG.ball.baseDiameter, -0.3);
}
