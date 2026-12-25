/**
 * 单机模式专用规则配置。
 * 与共享的 CONFIG 隔离，避免影响多人联机服务端与共享物理的原有数值。
 */

import { clamp } from './config';

export const SOLO = {
  world: {
    width: 18,
    depth: 14,
    wallHeight: 3,
    gravity: -9.81,
    maxSurfaceHeight: 2.2,
  },

  ball: {
    startYarn: 6,
    startStrands: 6,
    baseDiameter: 0.34,
    minDiameter: 0.12,
    maxDiameter: 1.05,
    /** 饱和成长曲线的尺度：约 66m 总毛线才达到撞晕门槛 */
    growthYarn: 100,
    accel: 16,
    airControl: 0.3,
    linearDamping: 0.55,
  },

  yarn: {
    minLen: 1.2,
    maxLen: 3.5,
    initial: 8,
    respawnCount: 1,
    respawnMin: 12,
    respawnMax: 18,
    max: 10,
    platformChance: 0.2,
    platformMaxRatio: 0.3,
    platformWeights: { low: 1, mid: 1.5, high: 2.2 },
    windRange: 0.95,
  },

  /** 高处的可推动小物件：推落后砸中猫可将其撞晕，不刷新 */
  pushProps: {
    minSourceHeight: 1.1,
    minFallSpeed: 0.25,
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

  events: {
    yarnRainFirst: 90,
    yarnRainInterval: 60,
    yarnRainCount: 2,
  },

  skills: {
    tighten: { cast: 1.2, cd: 3 },
    relax: { cast: 0, cd: 0 },
    wind: { cast: 1.5, cd: 0.4 },
    cut: { cast: 0.4, cd: 6 },
  },

  anchor: {
    ropeSpeed: 1.4,
    minRopeMargin: 0.25,
    swingAirControl: 0.8,
    rayMargin: 0.12,
  },

  exposure: {
    impactSpeed: 2.5,
    impactDrop: 0.45,
    impactChance: 0.4,
    overspeedRatio: 1.15,
    overspeedChance: 0.5,
    rollCooldown: 0.7,
    castingMoveScale: 0.45,
  },

  cat: {
    fov: 90,
    sight: 4.5,
    sightHeight: 2.4,
    /** 丢失玩家视线多久后放弃追击 */
    loseTime: 1.5,
    catchHeight: 0.9,
    jumpHeight: 1.4,
    jumpRange: 1.8,
    jumpWindup: 0.2,
    jumpDur: 0.55,
    jumpPeak: 0.35,
    jumpCd: 0.8,
    landingInset: 0.25,
    jumpClearance: 0.85,
    patrolSpeed: 1.5,
    chaseSpeed: 3.6,
    patrolMin: 1.5,
    patrolMax: 3,
    pounceRange: 2.8,
    pounceWindup: 0.75,
    pounceDash: 0.45,
    pounceDist: 2.6,
    pounceCd: 3.2,
    pounceRecover: 1.1,
    catchRadius: 0.62,
    playDuration: 2.0,
    retreatSpeed: 2.2,
    boredDistance: 4,
    boredDuration: 4.5,
    /** 抓玩结束后，至少厌烦地忽略该玩家这么久（秒） */
    boredCooldown: 12,
    exposeChance: 0.35,
    stealExposedMin: 1,
    stealExposedMax: 3,
    stealNormalMin: 0,
    stealNormalMax: 1,
    loseRadius: 1.2,
    navCell: 0.35,
    agentRadius: 0.31,
    bodyRadius: 0.42,
    /** 多猫之间的最小间距 */
    minSeparation: 0.85,
    repathInterval: 0.3,
    stuckLimit: 0.6,

    /** 滚动噪音：贴地速度越快，动静半径越大 */
    noise: {
      quietSpeed: 1.1,
      maxSpeed: 4.2,
      maxRadius: 7,
      wakeRadiusScale: 0.85,
      wakeDelay: 0.3,
    },

    /** 疲劳：玩累了就回窝睡觉 */
    fatigue: {
      max: 100,
      startMin: 35,
      startMax: 65,
      patrolGain: 1.0,
      investigateGain: 2.2,
      chaseGain: 3.0,
      retreatGain: 0.8,
      sleepMin: 16,
      sleepMax: 22,
      wakeFatigue: 20,
    },

    investigateSpeed: 2.2,
    investigateArrive: 0.75,
    investigateLookTime: 2.2,
    restSpeed: 1.9,
    restArrive: 0.35,
    wakeGrace: 0.6,

    /** 玩家达到撞晕体型后，猫主动躲避滚动路径 */
    dodgeSpeed: 3.5,
    dodgeTime: 0.45,
    dodgeLookahead: 0.9,
    dodgeClearance: 0.55,
    dodgeProximity: 1.2,

    /** 滚动撞晕 */
    stun: {
      diameter: 0.66,
      minSpeed: 2.0,
      duration: 12,
      immuneAfter: 1.0,
      hitCooldown: 0.4,
      bounce: 1.4,
    },
  },

  match: {
    /** 撞倒拖把所需的速度 */
    knockSpeed: 2.6,
  },
};

/** 单机毛线长度 → 毛线球直径（m）：饱和成长，前期增长明显，后期接近上限 */
export function soloDiameterFromYarn(yarn: number): number {
  const { startYarn, baseDiameter, maxDiameter, minDiameter, growthYarn } = SOLO.ball;
  if (yarn <= 0) return minDiameter;
  const extra = Math.max(0, yarn - startYarn);
  const raw = baseDiameter + (maxDiameter - baseDiameter) * (1 - Math.exp(-extra / growthYarn));
  return clamp(raw, minDiameter, maxDiameter);
}

/** 单机直径 → 最大速度（越大越慢） */
export function soloMaxSpeedOf(diameter: number): number {
  return 4.2 * Math.pow(Math.max(diameter, SOLO.ball.minDiameter) / SOLO.ball.baseDiameter, -0.3);
}
