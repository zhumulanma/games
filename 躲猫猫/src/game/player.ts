import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Ball } from '../player/ball';
import { CONFIG } from '../config';

export type SkillType = 'tighten' | 'relax' | 'wind' | 'cut';

export interface PlayerInput {
  wish: THREE.Vector3;
  tighten: boolean;
  relax: boolean;
  wind: boolean;
  cut: boolean;
}

export const SKILL_CAST: Record<SkillType, number> = {
  tighten: CONFIG.skills.tighten.cast,
  relax: CONFIG.skills.relax.cast,
  wind: CONFIG.skills.wind.cast,
  cut: CONFIG.skills.cut.cast,
};

export const SKILL_CD: Record<SkillType, number> = {
  tighten: CONFIG.skills.tighten.cd,
  relax: CONFIG.skills.relax.cd,
  wind: CONFIG.skills.wind.cd,
  cut: CONFIG.skills.cut.cd,
};

/** 一名玩家：毛线球 + 技能/状态机 */
export class Player {
  readonly ball: Ball;
  readonly color: number;
  readonly name: string;
  readonly isBot: boolean;

  /** 露出线头 */
  exposed = false;
  /** 被猫按住 */
  held = false;
  /** 硬直（被断开反制） */
  stun = 0;
  /** 淘汰 */
  eliminated = false;

  casting: { type: SkillType; t: number } | null = null;
  cds: Record<SkillType, number> = { tighten: 0, relax: 0, wind: 0, cut: 0 };
  /** 正在与谁缠绕（对称关系） */
  entangledWith: Player | null = null;
  /** 当前连接的挂点 */
  anchorId: number | null = null;
  /** 当前挂点绳长（由缩紧收线缩短） */
  anchorRope = 0;
  /** 露出线头的随机判定冷却 */
  exposeCd = 0;
  /** 被其他玩家撞击抢线的冷却 */
  bumpCd = 0;
  /** 被卡在夹缝里的持续时间 */
  stuckT = 0;
  /** 上一帧技能输入，用于点击沿和距离提示 */
  lastHeld: Record<SkillType, boolean> = { tighten: false, relax: false, wind: false, cut: false };

  constructor(
    world: RAPIER.World,
    scene: THREE.Scene,
    spawn: THREE.Vector3,
    color: number,
    name: string,
    isBot: boolean,
  ) {
    this.ball = new Ball(world, scene, spawn, color);
    this.color = color;
    this.name = name;
    this.isBot = isBot;
  }

  get yarn(): number {
    return this.ball.yarn;
  }

  get diameter(): number {
    return this.ball.diameter;
  }

  get alive(): boolean {
    return !this.eliminated;
  }

  get canAct(): boolean {
    return !this.eliminated && !this.held && this.stun <= 0;
  }

  /** 「断开」是否可用：线头露出、缠绕中或挂点中 */
  get canUseCut(): boolean {
    return this.alive && (this.exposed || this.entangledWith !== null || this.anchorId !== null);
  }

  setExposed(v: boolean) {
    if (this.eliminated) return;
    this.exposed = v;
    this.ball.setExposed(v);
  }

  eliminate() {
    if (this.eliminated) return;
    this.eliminated = true;
    this.held = false;
    this.casting = null;
    this.entangledWith = null;
    this.anchorId = null;
    this.anchorRope = 0;
    this.exposed = false;
    this.ball.destroy();
  }
}
