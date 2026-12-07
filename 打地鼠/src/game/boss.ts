import * as THREE from 'three';
import { BOSS, DIFFICULTIES, ROLES, ROOM } from '../config';
import type { DifficultyDef, PhaseIndex } from '../config';
import type { HookState } from '../types';
import { angleDelta, clamp, damp, dist2D } from '../utils';
import { createBossModel, createHookModel, createTelegraphRing, type BossModel, type HookModel } from '../scene/actors';
import type { DungeonRoom } from '../scene/room';
import type { Player } from './player';

type BossState =
  | 'patrol'
  | 'investigate'
  | 'chase'
  | 'hammerWindup'
  | 'hammerStrike'
  | 'hammerRecover'
  | 'chargeWindup'
  | 'chargeDash'
  | 'chargeRecover'
  | 'smashApproach'
  | 'hookWindup'
  | 'hookFire'
  | 'hookRecover';

export interface BossHooks {
  onSound: (
    kind:
      | 'step'
      | 'gear'
      | 'hammerWindup'
      | 'hammerImpact'
      | 'hookWindup'
      | 'hookCastWater'
      | 'hookCastFloor'
      | 'hookHit'
      | 'hookReelStart'
      | 'hookReelStop'
  ) => void;
  onHammerStun: (player: Player) => void;
  onHammerSlam: (x: number, z: number, tableIndices: number[]) => void;
  onChargeStart: (target: Player) => void;
  onChargeKnockdown: (player: Player) => void;
  onHookHit: (player: Player, blocked: boolean, targetId: number) => void;
}

interface TargetPoint {
  x: number;
  y: number;
  z: number;
}

interface HookTarget {
  player: Player;
  points: TargetPoint[];
  viaLid: number;
}

export class Boss {
  readonly root = new THREE.Group();
  readonly model: BossModel;
  readonly hook: HookModel;
  readonly position = new THREE.Vector3(0, 0, 3);

  yaw = Math.PI;
  speed = 0;
  phase: PhaseIndex = 0;


  private room: DungeonRoom;
  private hooks: BossHooks;
  private state: BossState = 'patrol';
  private stateTimer = 0;
  private time = 0;
  private patrolTarget = new THREE.Vector3(0, 0, 4);
  private patrolWait = 0;
  private targetId = -1;
  private lostTimer = 0;
  private noiseTarget: THREE.Vector3 | null = null;
  /** 诱饵强制吸引剩余时间 */
  private distractTimer = 0;

  private hookCooldown = 7;
  private hammerCooldown = 1.5;
  private smashCooldown = 16;
  private hookTarget: HookTarget | null = null;
  private hookedPlayer: Player | null = null;
  /** 被拖到身边后恢复控制的倒计时 */
  private hookControlTimer = -1;
  private hookRuntime: HookState = {
    active: false,
    points: [],
    segment: 0,
    t: 0,
    speed: BOSS.hookSpeed,
    targetId: -1,
    retracting: false,
    head: { x: 0, y: 0, z: 0 },
    hit: false,
  };
  private smashTarget = -1;
  private activeHammer: 'L' | 'R' = 'R';
  private hammerImpacted = false;
  private stagnant = 0;

  /** 连续锤击未命中次数 */
  private hammerMissStreak = 0;
  /** 野蛮冲撞冷却 */
  private chargeCooldown = 0;
  private chargeTargetId = -1;
  private chargeDir = new THREE.Vector3(0, 0, 1);
  private chargeTraveled = 0;
  private chargeHitIds = new Set<number>();
  /** 本帧玩家引用，供落锤躲避窗口使用 */
  private allPlayers: Player[] = [];
  /** 本次冲撞结束后的硬直时长（撞中目标时缩短） */
  private chargeRecoverTime: number = BOSS.chargeRecover;

  private hammerRing: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial };
  private hookRing: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial };
  private effects = new THREE.Group();
  private shockwaves: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number }[] = [];
  private stepTimer = 0;
  private gearTimer = 0;
  private animTime = 0;
  private reelBlend = 0;
  private lastHookOrigin = new THREE.Vector3(0, 1.6, 0);
  private difficulty: DifficultyDef = DIFFICULTIES[1];
  /** 暴怒等级 0-2，提升移速、转身与攻击节奏 */
  private enrageLevel = 0;

  constructor(room: DungeonRoom, hooks: BossHooks, difficulty: DifficultyDef = DIFFICULTIES[1]) {
    this.room = room;
    this.hooks = hooks;
    this.difficulty = difficulty;
    this.hammerCooldown = 1.5 / this.attackFactor();
    this.hookCooldown = 7 / this.attackFactor();
    this.model = createBossModel();
    this.hook = createHookModel();
    this.root.add(this.model.group);
    this.root.add(this.hook.group);
    this.root.add(this.effects);

    this.hammerRing = createTelegraphRing(0xffa53c);
    this.root.add(this.hammerRing.mesh);
    this.hookRing = createTelegraphRing(0xff3a2a);
    this.root.add(this.hookRing.mesh);

    this.model.group.position.copy(this.position);
    this.model.group.rotation.y = this.yaw;
    this.pickPatrolTarget();
  }

  setPhase(phase: PhaseIndex): void {
    if (phase === this.phase) return;
    this.phase = phase;
    this.hookCooldown = Math.min(this.hookCooldown, this.cooldownForPhase());
  }

  enrage(): void {
    if (this.enrageLevel >= BOSS.enrageMaxLevel) return;
    this.enrageLevel += 1;
    this.hookCooldown = Math.min(this.hookCooldown, 2);
    this.smashCooldown = Math.min(this.smashCooldown, 2);
    this.chargeCooldown = Math.min(this.chargeCooldown, 3);
  }

  get enraged(): boolean {
    return this.enrageLevel > 0;
  }

  get currentStateLabel(): string {
    switch (this.state) {
      case 'patrol':
        return '巡视';
      case 'investigate':
        return '循声';
      case 'chase':
        return '追击';
      case 'hammerWindup':
        return '举锤';
      case 'hammerStrike':
        return '锤击';
      case 'hammerRecover':
        return '硬直';
      case 'chargeWindup':
        return '野蛮冲撞蓄力';
      case 'chargeDash':
        return '野蛮冲撞';
      case 'chargeRecover':
        return '冲撞硬直';
      case 'smashApproach':
        return '逼近食物桌';
      case 'hookWindup':
        return '甩钩蓄力';
      case 'hookFire':
        return '甩钩';
      case 'hookRecover':
        return '收线硬直';
      default:
        return '巡视';
    }
  }

  private speedFactor(): number {
    return (
      (this.phase >= 2 ? 1.12 : 1) *
      this.difficulty.bossSpeed *
      (1 + BOSS.enrageSpeedBonus * this.enrageLevel)
    );
  }

  private turnFactor(): number {
    return this.difficulty.bossTurn * (1 + BOSS.enrageTurnBonus * this.enrageLevel);
  }

  /** 攻击节奏倍率：难度 × 暴怒加成 */
  private attackFactor(): number {
    return this.difficulty.bossAttack * (1 + BOSS.enrageAttackBonus * this.enrageLevel);
  }

  private cooldownForPhase(): number {
    return BOSS.hookCooldown[Math.min(this.phase, 2)] / this.attackFactor();
  }

  private hammerWindupDuration(): number {
    return BOSS.hammerWindup / this.attackFactor();
  }

  /** 制造声响吸引 Boss */
  hear(x: number, z: number, strength = 1): void {
    if (this.isAttacking()) return;
    const d = dist2D(this.position.x, this.position.z, x, z);
    if (d > 16 * strength) return;
    if (this.targetId >= 0 && this.state === 'chase') return;
    this.noiseTarget = new THREE.Vector3(x, 0, z);
    if (this.state !== 'smashApproach') this.setState('investigate');
  }

  /** 诱饵：强制鼠王前往指定位置调查一段时间 */
  distract(x: number, z: number, duration: number): boolean {
    if (this.isAttacking() || this.state === 'smashApproach') return false;
    this.targetId = -1;
    this.noiseTarget = new THREE.Vector3(x, 0, z);
    this.setState('investigate');
    this.distractTimer = duration;
    return true;
  }

  private isAttacking(): boolean {
    return (
      this.state === 'hammerWindup' ||
      this.state === 'hammerStrike' ||
      this.state === 'chargeWindup' ||
      this.state === 'chargeDash' ||
      this.state === 'chargeRecover' ||
      this.state === 'hookWindup' ||
      this.state === 'hookFire'
    );
  }

  private setState(state: BossState): void {
    this.state = state;
    this.stateTimer = 0;
  }

  // ------------------------------------------------------------------ 主更新
  update(dt: number, players: Player[]): void {
    this.allPlayers = players;
    this.time += dt;
    this.animTime += dt;
    this.stateTimer += dt;
    this.hookCooldown -= dt;
    this.hammerCooldown -= dt;
    this.smashCooldown -= dt;
    this.chargeCooldown = Math.max(0, this.chargeCooldown - dt);
    this.distractTimer = Math.max(0, this.distractTimer - dt);

    if (this.hookedPlayer) {
      if (!this.hookedPlayer.alive) {
        this.hookedPlayer = null;
        this.hookControlTimer = -1;
      } else if (this.hookControlTimer > 0) {
        this.hookControlTimer -= dt;
        if (this.hookControlTimer <= 0 && this.hookedPlayer.state.mode === 'hooked') {
          this.hookedPlayer.setMode('floor');
        }
      }
    }

    this.updatePerception(dt, players);
    this.updatePickingPatrol(dt);
    this.maybeStartCharge(players);

    switch (this.state) {
      case 'patrol':
        this.updatePatrol(dt);
        this.maybeStartSmash(players);
        this.maybeStartHook(players);
        break;
      case 'investigate':
        this.updateInvestigate(dt);
        this.maybeStartSmash(players);
        this.maybeStartHook(players);
        break;
      case 'chase':
        this.updateChase(dt, players);
        break;
      case 'hammerWindup':
        this.speed = 0;
        this.turnToward(this.hammerTargetAngle(players), dt, 0.7);
        this.updateHammerWindup();
        break;
      case 'hammerStrike':
        this.speed = 0;
        this.updateHammerStrike(players);
        break;
      case 'hammerRecover':
        this.speed = 0;
        this.updateHammerRecover();
        break;
      case 'chargeWindup':
        this.speed = 0;
        this.updateChargeWindup();
        break;
      case 'chargeDash':
        this.updateChargeDash(dt, players);
        break;
      case 'chargeRecover':
        this.speed = 0;
        this.updateChargeRecover();
        break;
      case 'smashApproach':
        this.updateSmashApproach(dt);
        break;
      case 'hookWindup':
        this.speed = 0;
        // 尾巴在身后：身体快速转向背对目标，让尾尖对准攻击目标
        this.turnToward(this.hookAimYaw() + Math.PI, dt, 3.4);
        this.updateHookWindup();
        break;
      case 'hookFire':
        this.speed = 0;
        break;
      case 'hookRecover':
        this.speed = 0;
        if (this.hookedPlayer) {
          if (!this.hookedPlayer.alive) {
            this.hookedPlayer = null;
            this.hookControlTimer = -1;
            if (this.stateTimer > 0.6) this.setState('chase');
          } else {
            const p = this.hookedPlayer.state.position;
            this.turnToward(Math.atan2(p.x - this.position.x, p.z - this.position.z), dt, 12);
            if (this.stateTimer > 0.4) this.startHammer();
          }
        } else if (this.stateTimer > 0.6) {
          this.setState('chase');
        }
        break;
    }

    this.updateHookFlight(dt, players);
    this.updateMovement(dt, players);
    this.updateVisuals(dt);
    this.updateEffects(dt);
  }

  // ------------------------------------------------------------------ 感知与巡逻
  private updatePerception(dt: number, players: Player[]): void {
    if (this.distractTimer > 0) return;
    if (
      this.state === 'hammerWindup' ||
      this.state === 'hammerStrike' ||
      this.state === 'chargeWindup' ||
      this.state === 'chargeDash' ||
      this.state === 'chargeRecover' ||
      this.state === 'hookWindup' ||
      this.state === 'hookFire' ||
      this.state === 'hookRecover'
    ) {
      return;
    }
    let best: Player | null = null;
    let bestScore = Infinity;
    for (const p of players) {
      if (!p.alive || p.state.mode === 'hooked') continue;
      const surfacing = p.state.mode === 'water' && p.state.atSurface;
      if (p.state.mode !== 'floor' && !surfacing) continue;
      const dx = p.state.position.x - this.position.x;
      const dz = p.state.position.z - this.position.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > 14) continue;
      const angle = Math.atan2(dx, dz);
      if (Math.abs(angleDelta(this.yaw, angle)) > 1.2) continue;
      let score = d + (surfacing ? 1.5 : 0);
      if (p.state.mode === 'stunned') score -= 4;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }

    if (best) {
      if (this.targetId !== best.state.id) {
        this.targetId = best.state.id;
        this.lostTimer = 0;
        if (this.state !== 'chase' && this.state !== 'smashApproach') this.setState('chase');
      }
      this.lostTimer = 0;
    } else if (this.state === 'chase') {
      this.lostTimer += dt;
      if (this.lostTimer > 4.5) {
        this.targetId = -1;
        this.setState('investigate');
        this.noiseTarget = new THREE.Vector3(this.position.x, 0, this.position.z);
      }
    }
  }

  private getTarget(players: Player[]): Player | null {
    return players.find((p) => p.state.id === this.targetId && p.alive) ?? null;
  }

  private updatePickingPatrol(dt: number): void {
    if (this.state === 'patrol') {
      this.patrolWait -= dt;
      if (this.patrolWait <= 0) this.pickPatrolTarget();
    }
  }

  private pickPatrolTarget(): void {
    const angle = Math.random() * Math.PI * 2;
    const radius = 3 + Math.random() * 7;
    this.patrolTarget.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    this.patrolWait = 2.5 + Math.random() * 2;
  }

  private updatePatrol(dt: number): void {
    const d = dist2D(this.position.x, this.position.z, this.patrolTarget.x, this.patrolTarget.z);
    if (d < 1.4) {
      this.speed = 0;
      this.patrolWait -= dt;
      return;
    }
    this.moveToward(this.patrolTarget.x, this.patrolTarget.z, 3.3, dt);
  }

  private updateInvestigate(dt: number): void {
    if (!this.noiseTarget) {
      this.setState('patrol');
      return;
    }
    const d = dist2D(this.position.x, this.position.z, this.noiseTarget.x, this.noiseTarget.z);
    if (d < 1.8) {
      this.speed = 0;
      this.yaw += Math.sin(this.time * 2) * dt * 0.8;
      if (this.stateTimer > 3) {
        this.noiseTarget = null;
        this.setState('patrol');
      }
      return;
    }
    this.moveToward(this.noiseTarget.x, this.noiseTarget.z, 4.5, dt);
  }

  // ------------------------------------------------------------------ 追击与锤击
  private updateChase(dt: number, players: Player[]): void {
    const target = this.getTarget(players);
    if (!target) {
      this.setState('patrol');
      return;
    }
    const s = target.state;

    if (s.mode === 'water') {
      // 只追击在水面换气（露头）的目标，走到最近开盖洞边缘
      const lid = this.room.nearestOpenLid(s.position.x, s.position.z, 2.4);
      if (!lid) {
        this.targetId = -1;
        this.setState('patrol');
        return;
      }
      const targetX = lid.center.x;
      const targetZ = lid.center.z;
      const d = dist2D(this.position.x, this.position.z, targetX, targetZ);
      if (d > 3.0) {
        this.moveToward(targetX, targetZ, this.followSpeed(), dt);
      } else {
        this.turnToward(Math.atan2(targetX - this.position.x, targetZ - this.position.z), dt, 1);
        this.speed = 0;
        if (this.hammerCooldown <= 0) {
          this.smashTarget = -1;
          this.startHammer();
        }
      }
      this.maybeStartHook(players);
      return;
    }

    const dx = s.position.x - this.position.x;
    const dz = s.position.z - this.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const angle = Math.atan2(dx, dz);
    const facing = Math.abs(angleDelta(this.yaw, angle));

    if (dist > BOSS.hammerRange * 0.82 || facing > 0.75) {
      this.moveToward(s.position.x, s.position.z, this.followSpeed(), dt);
    } else {
      this.speed = 0;
      this.turnToward(angle, dt, 1);
      if (this.hammerCooldown <= 0 && facing < 0.6) {
        this.smashTarget = -1;
        this.startHammer();
      }
    }
    this.maybeStartHook(players);
  }

  private followSpeed(): number {
    return BOSS.maxSpeed * this.speedFactor();
  }

  private startHammer(): void {
    this.activeHammer = this.activeHammer === 'L' ? 'R' : 'L';
    this.hammerImpacted = false;
    this.setState('hammerWindup');
    this.stateTimer = 0;
    this.hookTarget = null;
    this.applyDodgeWindow();
    this.hooks.onSound('hammerWindup');
  }

  /** 落锤前留出固定躲避时间：放开被钩玩家，并让附近撞倒玩家提前起身 */
  private applyDodgeWindow(): void {
    const impactDelay = this.hammerWindupDuration() + BOSS.hammerImpactTime;
    const dodgeDelay = Math.max(0, impactDelay - BOSS.hammerDodgeWindow);
    if (this.hookedPlayer) {
      this.hookControlTimer = dodgeDelay;
    }
    for (const p of this.allPlayers) {
      if (!p.alive || p.state.mode !== 'knocked') continue;
      const d = dist2D(p.state.position.x, p.state.position.z, this.position.x, this.position.z);
      if (d > BOSS.hammerRange + 1.2) continue;
      p.state.stunTimer = Math.min(p.state.stunTimer, dodgeDelay);
    }
  }

  private hammerTargetAngle(players: Player[]): number {
    if (this.smashTarget >= 0) {
      const table = this.room.tables[this.smashTarget];
      if (table) {
        return Math.atan2(table.center.x - this.position.x, table.center.z - this.position.z);
      }
    }
    const target = this.getTarget(players);
    if (target) {
      return Math.atan2(target.state.position.x - this.position.x, target.state.position.z - this.position.z);
    }
    return this.yaw;
  }

  private updateHammerWindup(): void {
    const duration = this.hammerWindupDuration();
    const p = clamp(this.stateTimer / duration, 0, 1);
    const fx = this.position.x + Math.sin(this.yaw) * 1.6;
    const fz = this.position.z + Math.cos(this.yaw) * 1.6;
    this.hammerRing.mesh.position.set(fx, 0.05, fz);
    this.hammerRing.mesh.visible = true;
    const scale = 1 + p * 2.0;
    this.hammerRing.mesh.scale.setScalar(scale);
    this.hammerRing.mat.opacity = 0.35 + p * 0.5;

    if (this.stateTimer >= duration) {
      this.hammerRing.mesh.visible = false;
      this.setState('hammerStrike');
    }
  }

  private doHammerStrike(players: Player[]): void {
    const impactX = this.position.x + Math.sin(this.yaw) * 1.6;
    const impactZ = this.position.z + Math.cos(this.yaw) * 1.6;
    this.hooks.onSound('hammerImpact');
    this.spawnShockwave(impactX, impactZ);

    let hitCount = 0;
    for (const p of players) {
      if (!p.alive) continue;
      const s = p.state;
      const isExposedSurface = s.mode === 'water' && s.atSurface;
      const isHooked = s.mode === 'hooked';
      const isKnocked = s.mode === 'knocked';
      if (s.mode !== 'floor' && !isExposedSurface && !isHooked && !isKnocked) continue;
      const dx = s.position.x - this.position.x;
      const dz = s.position.z - this.position.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      const range = isExposedSurface ? BOSS.hammerRange + 1.6 : BOSS.hammerRange;
      if (d > range) continue;
      const angle = Math.atan2(dx, dz);
      if (Math.abs(angleDelta(this.yaw, angle)) > BOSS.hammerArc) continue;
      hitCount += 1;
      this.hooks.onHammerStun(p);
    }
    // 连续空锤累计；一旦命中则清零
    this.hammerMissStreak = hitCount > 0 ? 0 : this.hammerMissStreak + 1;

    const tables: number[] = [];
    this.room.tables.forEach((table) => {
      if (table.destroyed) return;
      const d = dist2D(impactX, impactZ, table.center.x, table.center.z);
      if (d < 2.7) tables.push(table.index);
    });
    this.smashTarget = -1;
    this.hooks.onHammerSlam(impactX, impactZ, tables);
    this.hammerCooldown = 3.4 / this.attackFactor();
    if (this.hookedPlayer) {
      if (this.hookedPlayer.state.mode === 'hooked') this.hookedPlayer.setMode('floor');
      this.hookedPlayer = null;
    }
  }

  private updateHammerStrike(players: Player[]): void {
    if (!this.hammerImpacted && this.stateTimer >= BOSS.hammerImpactTime) {
      this.hammerImpacted = true;
      this.doHammerStrike(players);
    }
    if (this.stateTimer > BOSS.hammerStrikeTime) {
      this.setState('hammerRecover');
    }
  }

  private updateHammerRecover(): void {
    if (this.stateTimer >= BOSS.hammerRecover) {
      this.setState('chase');
    }
  }

  // ------------------------------------------------------------------ 野蛮冲撞
  /** 从存活的地板玩家中选出所在方向人数最多、且路线尽量通畅的目标 */
  private pickChargeTarget(players: Player[]): Player | null {
    const candidates = players.filter((p) => p.alive && p.state.mode === 'floor');
    let best: Player | null = null;
    let bestCount = -1;
    let bestDist = Infinity;
    let bestBlocked = true;
    for (const candidate of candidates) {
      const dx = candidate.state.position.x - this.position.x;
      const dz = candidate.state.position.z - this.position.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < 0.05 || d > BOSS.chargeRange) continue;
      const ux = dx / d;
      const uz = dz / d;
      let count = 0;
      for (const other of candidates) {
        const ox = other.state.position.x - this.position.x;
        const oz = other.state.position.z - this.position.z;
        const od = Math.sqrt(ox * ox + oz * oz);
        if (od < 0.05 || od > 12) continue;
        // 统计该方向约 ±35° 扇区内的玩家数
        if ((ox * ux + oz * uz) / od > 0.82) count += 1;
      }
      // 路线被大型障碍挡住时降低优先级，优先选择能直接冲到的目标
      const blocked = this.room.hasLargeObstacleOnSegment(
        this.position.x,
        this.position.z,
        candidate.state.position.x,
        candidate.state.position.z,
        0.85
      );
      const better =
        best === null ||
        (bestBlocked !== blocked && !blocked) ||
        (bestBlocked === blocked && (count > bestCount || (count === bestCount && d > bestDist)));
      if (!better) continue;
      best = candidate;
      bestCount = count;
      bestDist = d;
      bestBlocked = blocked;
    }
    return best;
  }

  private maybeStartCharge(players: Player[]): void {
    if (this.hammerMissStreak < this.difficulty.chargeMissThreshold || this.chargeCooldown > 0) return;
    if (this.state !== 'patrol' && this.state !== 'investigate' && this.state !== 'chase') return;
    const target = this.pickChargeTarget(players);
    if (!target) return;
    this.startCharge(target);
  }

  private startCharge(target: Player): void {
    const dx = target.state.position.x - this.position.x;
    const dz = target.state.position.z - this.position.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > 0.05) {
      this.chargeDir.set(dx / d, 0, dz / d);
      this.yaw = Math.atan2(dx, dz);
    }
    this.chargeTargetId = target.state.id;
    this.targetId = target.state.id;
    this.smashTarget = -1;
    this.chargeTraveled = 0;
    this.chargeHitIds.clear();
    this.chargeRecoverTime = BOSS.chargeRecover;
    this.chargeCooldown = BOSS.chargeCooldown * this.difficulty.chargeCooldownScale;
    this.hammerMissStreak = 0;
    this.speed = 0;
    this.setState('chargeWindup');
    this.hooks.onChargeStart(target);
    this.hooks.onSound('hammerWindup');
  }

  private updateChargeWindup(): void {
    this.speed = 0;
    const p = clamp(this.stateTimer / BOSS.chargeWindup, 0, 1);
    const fx = this.position.x + this.chargeDir.x * 1.8;
    const fz = this.position.z + this.chargeDir.z * 1.8;
    this.hammerRing.mesh.position.set(fx, 0.05, fz);
    this.hammerRing.mesh.visible = true;
    this.hammerRing.mesh.scale.setScalar(1.2 + p * 1.5);
    this.hammerRing.mat.opacity = 0.4 + p * 0.5;

    if (this.stateTimer >= BOSS.chargeWindup) {
      this.hammerRing.mesh.visible = false;
      this.setState('chargeDash');
      this.hooks.onSound('gear');
    }
  }

  private updateChargeDash(dt: number, players: Player[]): void {
    const speed = BOSS.chargeSpeed * this.difficulty.bossSpeed;
    const step = speed * dt;
    this.speed = speed;
    const intendedX = this.position.x + this.chargeDir.x * step;
    const intendedZ = this.position.z + this.chargeDir.z * step;
    this.position.x = intendedX;
    this.position.z = intendedZ;
    this.chargeTraveled += step;

    // 撞墙或撞上大型掩体时停止冲刺；小型桌椅/木箱可直接撞开
    this.room.resolveObstacles(this.position, 0.9, true);
    const blocked = dist2D(this.position.x, this.position.z, intendedX, intendedZ) > 0.01;

    if (!this.checkChargeHits(players) && this.state === 'chargeDash') {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.14;
        this.hooks.onSound('step');
      }
      if (blocked || this.chargeTraveled >= BOSS.chargeRange) {
        this.spawnShockwave(this.position.x, this.position.z);
        // 撞上大型障碍：冲击波震倒附近玩家，避免技能完全空放
        if (blocked) this.applyChargeImpact(players);
        this.chargeRecoverTime = BOSS.chargeRecover;
        this.setState('chargeRecover');
      }
    }
  }

  /** 冲撞撞上大型障碍时的范围震地 */
  private applyChargeImpact(players: Player[]): void {
    for (const p of players) {
      if (!p.alive || p.state.mode !== 'floor') continue;
      const id = p.state.id;
      if (this.chargeHitIds.has(id)) continue;
      const d = dist2D(p.state.position.x, p.state.position.z, this.position.x, this.position.z);
      if (d > BOSS.chargeHitRadius + 1.5) continue;
      this.chargeHitIds.add(id);
      this.hooks.onChargeKnockdown(p);
    }
  }

  /** 返回是否命中了冲撞主目标 */
  private checkChargeHits(players: Player[]): boolean {
    let primaryHit = false;
    for (const p of players) {
      if (!p.alive || p.state.mode !== 'floor') continue;
      const id = p.state.id;
      if (this.chargeHitIds.has(id)) continue;
      const d = dist2D(p.state.position.x, p.state.position.z, this.position.x, this.position.z);
      if (d > BOSS.chargeHitRadius) continue;
      this.chargeHitIds.add(id);
      if (id === this.chargeTargetId) {
        primaryHit = true;
        this.spawnShockwave(p.state.position.x, p.state.position.z);
        this.hooks.onHammerStun(p);
      } else {
        this.hooks.onChargeKnockdown(p);
      }
    }
    if (primaryHit) {
      this.speed = 0;
      // 撞中主目标后缩短硬直并让大锤尽快就绪，形成冲撞接锤的连段
      this.chargeRecoverTime = BOSS.chargeHitRecover;
      this.hammerCooldown = Math.min(this.hammerCooldown, 0.1);
      // 疯狂难度：撞中主目标时附带范围震地，波及附近其他人
      if (this.difficulty.chargeImpactShock) this.applyChargeImpact(players);
      this.setState('chargeRecover');
    }
    return primaryHit;
  }

  private updateChargeRecover(): void {
    if (this.stateTimer >= this.chargeRecoverTime) {
      this.setState('chase');
    }
  }

  // ------------------------------------------------------------------ 砸桌
  private nearestTable(): number {
    let best = -1;
    let bestDist = Infinity;
    this.room.tables.forEach((t) => {
      if (t.destroyed) return;
      const d = dist2D(this.position.x, this.position.z, t.center.x, t.center.z);
      if (d < bestDist) {
        bestDist = d;
        best = t.index;
      }
    });
    return best;
  }

  private maybeStartSmash(players: Player[]): void {
    if (this.phase < 1) return;
    if (this.smashCooldown > 0) return;
    if (this.getTarget(players)) return;
    const table = this.nearestTable();
    if (table < 0) return;
    this.smashTarget = table;
    this.smashCooldown = this.phase >= 2 ? 14 : 20;
    this.setState('smashApproach');
    this.noiseTarget = null;
  }

  private updateSmashApproach(dt: number): void {
    const table = this.room.tables[this.smashTarget];
    if (!table || table.destroyed) {
      this.setState('patrol');
      return;
    }
    const d = dist2D(this.position.x, this.position.z, table.center.x, table.center.z);
    if (d > 2.6) {
      this.moveToward(table.center.x, table.center.z, this.followSpeed() * 0.9, dt);
    } else {
      this.speed = 0;
      this.startHammer();
    }
  }

  // ------------------------------------------------------------------ 鱼钩
  private playerPoint(p: Player): TargetPoint {
    return {
      x: p.state.position.x,
      y: p.state.position.y + (p.state.mode === 'water' ? 0.85 : 1.0),
      z: p.state.position.z,
    };
  }

  /** 疯狂难度：按玩家当前移动方向预判落点，钩子更容易抓到走位目标 */
  private predictAim(p: Player): { x: number; z: number } {
    const s = p.state;
    const lead = this.difficulty.hookLead;
    if (lead <= 0 || s.speed < 0.3) return { x: s.position.x, z: s.position.z };
    const speed = Math.min(s.speed, 8);
    let x = s.position.x + Math.sin(s.yaw) * speed * lead;
    let z = s.position.z + Math.cos(s.yaw) * speed * lead;
    const r = Math.hypot(x, z);
    const maxR = ROOM.floorRadius - 0.3;
    if (r > maxR) {
      x = (x / r) * maxR;
      z = (z / r) * maxR;
    }
    return { x, z };
  }

  private buildHookTarget(p: Player): HookTarget | null {
    const point = this.playerPoint(p);
    const aim = this.predictAim(p);
    point.x = aim.x;
    point.z = aim.z;
    const origin = this.getHookOrigin();
    if (p.state.mode === 'floor' || p.state.mode === 'stunned') {
      if (p.state.mode === 'stunned' && p.state.position.y < ROOM.waterY - 0.6) {
        const lid = this.room.nearestOpenLid(p.state.position.x, p.state.position.z, 2.4);
        if (!lid) return null;
        return {
          player: p,
          viaLid: lid.index,
          points: [
            origin,
            { x: lid.center.x, y: 1.7, z: lid.center.z },
            { x: lid.center.x, y: ROOM.waterY + 0.05, z: lid.center.z },
            point,
          ],
        };
      }
      return { player: p, viaLid: -1, points: [origin, point] };
    }

    if (p.state.mode === 'water') {
      const lid = this.room.nearestOpenLid(p.state.position.x, p.state.position.z, ROOM.holeRadius + 1.2);
      if (!lid) return null;
      return {
        player: p,
        viaLid: lid.index,
        points: [
          origin,
          { x: lid.center.x, y: 1.7, z: lid.center.z },
          { x: lid.center.x, y: ROOM.waterY + 0.05, z: lid.center.z },
          point,
        ],
      };
    }
    return null;
  }

  private pickHookTarget(players: Player[]): HookTarget | null {
    let best: HookTarget | null = null;
    let bestDist = Infinity;

    for (const p of players) {
      if (!p.alive || p.state.mode === 'hooked') continue;
      const built = this.buildHookTarget(p);
      if (!built) continue;
      const d = dist2D(this.position.x, this.position.z, p.state.position.x, p.state.position.z);
      // 近处交给大锤，鱼钩只处理远处目标；不再给击晕目标额外优先级
      if (d < BOSS.hookMinRange) continue;
      if (d < bestDist) {
        bestDist = d;
        best = built;
      }
    }
    return best;
  }

  private maybeStartHook(players: Player[]): void {
    if (this.hookCooldown > 0) return;
    if (this.state === 'hookWindup' || this.state === 'hookFire' || this.state === 'hookRecover') return;
    if (this.hookRuntime.active) return;
    const target = this.pickHookTarget(players);
    if (!target) return;
    this.hookTarget = target;
    this.setState('hookWindup');
    this.hooks.onSound('hookWindup');
    // 预警标记
    const last = target.points[target.points.length - 1];
    this.hookRing.mesh.position.set(last.x, last.y < 0 ? last.y + 0.1 : 0.06, last.z);
    this.hookRing.mesh.visible = true;
  }

  private hookAimYaw(): number {
    if (!this.hookTarget) return this.yaw;
    const p = this.hookTarget.player.state.position;
    return Math.atan2(p.x - this.position.x, p.z - this.position.z);
  }

  private hookWindupDuration(): number {
    const role = this.hookTarget?.player.state.role;
    return (BOSS.hookWindup * (role ? ROLES[role].hookWindup : 1)) / this.difficulty.bossAttack;
  }

  private updateHookWindup(): void {
    const duration = this.hookWindupDuration();
    const p = clamp(this.stateTimer / duration, 0, 1);
    this.hookRing.mat.opacity = 0.3 + p * 0.6;
    this.hookRing.mesh.scale.setScalar(0.8 + p * 0.5);
    if (this.stateTimer >= duration) {
      this.hookRing.mesh.visible = false;
      this.launchHook();
    }
  }

  private getHookOrigin(): TargetPoint {
    this.model.group.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    this.model.hookAnchor.getWorldPosition(v);
    this.lastHookOrigin.copy(v);
    return { x: v.x, y: v.y, z: v.z };
  }

  private launchHook(): void {
    if (!this.hookTarget) {
      this.setState('chase');
      return;
    }
    // 蓄力结束时按玩家当前位置重建路径
    const rebuilt = this.buildHookTarget(this.hookTarget.player);
    const origin = this.getHookOrigin();
    const rawPoints = rebuilt ? rebuilt.points : this.hookTarget.points;
    const points = rawPoints.map((pt) => ({ ...pt }));
    points[0] = origin;
    const targetRole = this.hookTarget.player.state.role;
    this.hookRuntime = {
      active: true,
      points,
      segment: 0,
      t: 0,
      speed: BOSS.hookSpeed * ROLES[targetRole].hookSpeed * this.difficulty.bossHookSpeed,
      targetId: this.hookTarget.player.state.id,
      retracting: false,
      head: { ...points[0] },
      hit: false,
    };
    this.hook.group.visible = true;
    this.setState('hookFire');
    this.hookCooldown = this.cooldownForPhase();
    const viaLid = rebuilt ? rebuilt.viaLid : this.hookTarget.viaLid;
    this.hooks.onSound(viaLid >= 0 ? 'hookCastWater' : 'hookCastFloor');
  }

  private updateHookFlight(dt: number, players: Player[]): void {
    if (!this.hookRuntime.active) return;
    const hook = this.hookRuntime;
    // 尾尖随动画摆动，钩线起点每帧重新贴合尾尖，避免连线脱节
    hook.points[0] = this.getHookOrigin();
    let remaining = hook.speed * dt * (hook.retracting ? 2.2 : 1);

    while (remaining > 1e-4) {
      if (hook.retracting) {
        if (hook.segment <= 0) {
          this.finishHook();
          return;
        }
        const a = hook.points[hook.segment];
        const b = hook.points[hook.segment - 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        const current = segLen * hook.t;
        const step = Math.min(remaining, 0.35);
        const newDist = current - step;
        if (newDist <= 0) {
          hook.segment -= 1;
          hook.t = 1;
        } else {
          hook.t = newDist / segLen;
        }
        remaining -= step;
      } else {
        const a = hook.points[hook.segment];
        const b = hook.points[hook.segment + 1];
        if (!b) {
          this.beginHookRetract();
          continue;
        }
        const segLen = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        const current = segLen * hook.t;
        const step = Math.min(remaining, 0.4);
        const newDist = current + step;
        if (newDist >= segLen) {
          hook.segment += 1;
          hook.t = 0;
          hook.head = { ...b };
        } else {
          hook.t = newDist / segLen;
          hook.head = {
            x: a.x + (b.x - a.x) * hook.t,
            y: a.y + (b.y - a.y) * hook.t,
            z: a.z + (b.z - a.z) * hook.t,
          };
        }
        remaining -= step;

        const hit = this.checkHookHit(players);
        if (hit) return;
        if (hook.segment >= hook.points.length - 1) {
          this.beginHookRetract();
          this.setState('hookRecover');
        }
      }
    }

    if (!hook.retracting) {
      // 当前段插值
      const a = hook.points[hook.segment];
      const b = hook.points[hook.segment + 1];
      if (b) {
        hook.head = {
          x: a.x + (b.x - a.x) * hook.t,
          y: a.y + (b.y - a.y) * hook.t,
          z: a.z + (b.z - a.z) * hook.t,
        };
      }
    } else {
      const a = hook.points[hook.segment];
      const b = hook.points[Math.max(0, hook.segment - 1)];
      if (a && b) {
        hook.head = {
          x: a.x + (b.x - a.x) * hook.t,
          y: a.y + (b.y - a.y) * hook.t,
          z: a.z + (b.z - a.z) * hook.t,
        };
      }
    }
    if (this.hookedPlayer) {
      if (!this.hookedPlayer.alive || this.hookedPlayer.state.mode !== 'hooked') {
        this.hookedPlayer = null;
      } else if (hook.retracting) {
        this.dragHookedPlayer(dt);
      }
    }
    this.updateHookVisual();
  }

  /** 被勾住的目标跟随钩头移动：先随钩线穿过洞口，再被拖到鼠王身边 */
  private dragHookedPlayer(dt: number): void {
    const p = this.hookedPlayer;
    if (!p) return;
    const s = p.state;
    const h = this.hookRuntime.head;
    s.position.x = damp(s.position.x, h.x, 25, dt);
    s.position.z = damp(s.position.z, h.z, 25, dt);
    s.position.y = damp(s.position.y, Math.min(0, h.y - 0.9), 16, dt);
    s.speed = 0;
    s.yaw = Math.atan2(this.position.x - s.position.x, this.position.z - s.position.z);
  }

  private checkHookHit(players: Player[]): boolean {
    const hook = this.hookRuntime;
    for (const p of players) {
      if (!p.alive) continue;
      const center = this.playerPoint(p);
      const d = Math.hypot(hook.head.x - center.x, hook.head.y - center.y, hook.head.z - center.z);
      if (d > 0.78) continue;
      hook.hit = true;
      this.hookedPlayer = p;
      p.applyHooked();
      this.beginHookRetract();
      const blocked = p.state.id !== hook.targetId;
      this.hooks.onHookHit(p, blocked, hook.targetId);
      this.hooks.onSound('hookHit');
      this.setState('hookRecover');
      return true;
    }
    return false;
  }

  private beginHookRetract(): void {
    if (this.hookRuntime.retracting) return;
    this.hookRuntime.retracting = true;
    this.hooks.onSound('hookReelStart');
  }

  private finishHook(): void {
    const captured = this.hookedPlayer;
    this.hookRuntime.active = false;
    this.hook.group.visible = false;
    this.hookTarget = null;
    this.hooks.onSound('hookReelStop');
    if (captured && captured.alive) {
      this.placeCaptured(captured);
      this.targetId = captured.state.id;
      this.smashTarget = -1;
      this.setState('hookRecover');
    } else {
      this.hookedPlayer = null;
      this.hookControlTimer = -1;
      if (this.state === 'hookFire') this.setState('hookRecover');
    }
  }

  /** 把勾住的目标放到鼠王身后（尾巴侧），随后转身用大锤砸击 */
  private placeCaptured(p: Player): void {
    const s = p.state;
    s.mode = 'hooked';
    s.position.x = this.position.x - Math.sin(this.yaw) * 1.7;
    s.position.z = this.position.z - Math.cos(this.yaw) * 1.7;
    s.position.y = 0;
    s.speed = 0;
    this.hookControlTimer = BOSS.hookControlDelay;
  }

  private updateHookVisual(): void {
    const hook = this.hookRuntime;
    this.model.tailHook.visible = !hook.active;
    if (!hook.active) {
      this.hook.group.visible = false;
      return;
    }
    this.hook.group.visible = true;
    const headPos = new THREE.Vector3(hook.head.x, hook.head.y, hook.head.z);
    this.hook.head.position.copy(headPos);
    if (headPos.distanceToSquared(this.lastHookOrigin) > 0.0025) {
      this.hook.head.lookAt(this.lastHookOrigin);
    }

    // 钩线按路径折线渲染，确保从尾巴到钩子始终经过开盖洞口，不穿地板或关闭的盖子
    const vertices: THREE.Vector3[] = [];
    const upTo = hook.retracting ? Math.max(0, hook.segment - 1) : hook.segment;
    for (let i = 0; i <= upTo && i < hook.points.length; i++) {
      const p = hook.points[i];
      vertices.push(new THREE.Vector3(p.x, p.y, p.z));
    }
    if (vertices.length === 0 || vertices[vertices.length - 1].distanceToSquared(headPos) > 1e-6) {
      vertices.push(headPos);
    }

    const up = new THREE.Vector3(0, 1, 0);
    for (const mesh of this.hook.lines) mesh.visible = false;
    for (let i = 0; i < vertices.length - 1 && i < this.hook.lines.length; i++) {
      const a = vertices[i];
      const b = vertices[i + 1];
      const seg = new THREE.Vector3().subVectors(b, a);
      const len = seg.length();
      if (len < 0.02) continue;
      const mesh = this.hook.lines[i];
      mesh.visible = true;
      mesh.position.copy(a).addScaledVector(seg, 0.5);
      mesh.scale.set(1, len, 1);
      mesh.quaternion.setFromUnitVectors(up, seg.normalize());
    }

    this.hook.light.intensity = 1.4 + Math.sin(this.time * 20) * 0.6;
  }

  // ------------------------------------------------------------------ 移动与朝向
  private moveToward(x: number, z: number, speed: number, dt: number): void {
    const dx = x - this.position.x;
    const dz = z - this.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < 0.001) {
      this.speed = 0;
      return;
    }
    let desired = Math.atan2(dx, dz);

    // 简易绕障：对正前方近距离障碍施加切向偏转，避免一路顶住掩体
    for (const o of this.room.obstacles) {
      const ox = o.x - this.position.x;
      const oz = o.z - this.position.z;
      const od = Math.hypot(ox, oz);
      const clearance = o.r + 0.9;
      if (od < 0.001 || od > clearance + 3 || od < clearance) continue;
      const forward = (ox * dx + oz * dz) / (od * dist);
      if (forward < 0.3) continue;
      const closeness = 1 - clamp((od - clearance) / 3, 0, 1);
      const side = Math.sign(ox * dz - oz * dx) || 1;
      desired -= side * closeness * 1.05;
    }

    const diff = angleDelta(this.yaw, desired);
    const maxTurn = BOSS.turnRate * this.turnFactor() * dt;
    this.yaw += clamp(diff, -maxTurn, maxTurn);

    const facing = Math.abs(angleDelta(this.yaw, desired));
    this.speed = speed * (facing < 0.35 ? 1 : facing < 1.1 ? 0.45 : 0);
    if (this.speed < 0.2) {
      this.speed = 0;
      this.stagnant += dt;
      if (this.stagnant > 2.5) {
        // 卡住时随机侧移一下
        this.yaw += Math.PI * 0.5 * dt * 3;
        if (this.stagnant > 4) this.stagnant = 0;
      }
    } else {
      this.stagnant = 0;
    }

    this.position.x += Math.sin(this.yaw) * this.speed * dt;
    this.position.z += Math.cos(this.yaw) * this.speed * dt;

    // 避免站进开启的洞口
    for (const lid of this.room.lids) {
      if (!lid.open) continue;
      const d = dist2D(this.position.x, this.position.z, lid.center.x, lid.center.z);
      if (d < ROOM.holeRadius + 0.8) {
        const push = (ROOM.holeRadius + 0.8 - d) / Math.max(d, 0.001);
        this.position.x += (this.position.x - lid.center.x) * push;
        this.position.z += (this.position.z - lid.center.z) * push;
      }
    }

    // 障碍推挤（缩小碰撞半径，避免鼠王卡在靠墙通道）
    this.room.resolveObstacles(this.position, 0.9);

    if (this.speed > 1) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = this.phase >= 2 ? 0.32 : 0.46;
        this.hooks.onSound('step');
      }
    }
  }

  private updateMovement(dt: number, players: Player[]): void {
    // 转向反馈：追击时大角度转身发出齿轮卡顿声
    if (this.state === 'chase') {
      const target = this.getTarget(players);
      if (target) {
        const desired = Math.atan2(target.state.position.x - this.position.x, target.state.position.z - this.position.z);
        if (Math.abs(angleDelta(this.yaw, desired)) > 0.65) {
          this.gearTimer -= dt;
          if (this.gearTimer <= 0) {
            this.gearTimer = 1.1;
            this.hooks.onSound('gear');
          }
        }
      }
    }
  }

  private turnToward(angle: number, dt: number, factor: number): void {
    const diff = angleDelta(this.yaw, angle);
    const maxTurn = BOSS.turnRate * this.turnFactor() * factor * dt;
    this.yaw += clamp(diff, -maxTurn, maxTurn);
  }

  private spawnShockwave(x: number, z: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffb060,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 32), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.06, z);
    this.effects.add(mesh);
    this.shockwaves.push({ mesh, mat, life: 0.6 });
  }

  private updateEffects(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      const t = 1 - Math.max(0, s.life) / 0.6;
      s.mesh.scale.setScalar(1 + t * 3.5);
      s.mat.opacity = 0.75 * (1 - t);
      if (s.life <= 0) {
        this.effects.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mat.dispose();
        this.shockwaves.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ 视觉
  private updateVisuals(dt: number): void {
    const m = this.model;
    m.group.position.set(this.position.x, 0, this.position.z);
    m.group.rotation.y = this.yaw;

    // 行走 / 待机
    const moving = this.speed > 0.2;
    const cycle = this.animTime * (moving ? 4.5 : 1.2);
    const swing = Math.sin(cycle) * (moving ? 0.5 : 0.04);
    const bob = Math.abs(Math.sin(cycle * 2)) * (moving ? 0.08 : 0.015);

    // 收线动作：钩子回收时身体后仰、双臂交替拉线、尾巴卷收
    const reeling = this.hookRuntime.active && this.hookRuntime.retracting;
    this.reelBlend = damp(this.reelBlend, reeling ? 1 : 0, 9, dt);
    const reelPulse = Math.sin(this.animTime * 9) * this.reelBlend;

    // 大锤：缓慢抬起蓄力 → 加速下砸 → 锤头按地停顿 → 由慢变快提起
    let armLift = -0.1;
    let hammerRot = 0;
    let hammerBodyDrop = 0;
    let hammerLean = 0;
    let hammerTwist = 0;
    let legBend = 0;
    let chargeLean = 0;
    let chargeTwist = 0;
    let chargeDrop = 0;
    if (this.state === 'hammerWindup') {
      const p = clamp(this.stateTimer / this.hammerWindupDuration(), 0, 1);
      const lift = p * p;
      armLift = -0.1 - 2.2 * lift;
      hammerLean = -0.1 * lift;
      hammerTwist = (this.activeHammer === 'L' ? 0.15 : -0.15) * lift;
      hammerBodyDrop = 0.04 * lift;
    } else if (this.state === 'hammerStrike') {
      const q = clamp(this.stateTimer / BOSS.hammerImpactTime, 0, 1);
      const slam = q * q * q;
      armLift = -2.3 + 2.1 * slam;
      hammerRot = 2.7 * slam;
      hammerLean = -0.1 + 0.45 * slam;
      hammerTwist = (this.activeHammer === 'L' ? -0.16 : 0.16) * slam;
      hammerBodyDrop = -0.15 * slam;
      legBend = 0.18 * slam;
    } else if (this.state === 'hammerRecover') {
      const hold = 0.22;
      const r = clamp((this.stateTimer - hold) / Math.max(0.01, BOSS.hammerRecover - hold), 0, 1);
      const lift = r * r;
      armLift = -0.2 + 0.1 * lift;
      hammerRot = 2.7 * (1 - lift);
      hammerLean = 0.35 * (1 - lift);
      hammerTwist = (this.activeHammer === 'L' ? -0.16 : 0.16) * (1 - lift);
      hammerBodyDrop = -0.15 * (1 - lift);
      legBend = 0.18 * (1 - lift);
    } else if (this.state === 'chargeWindup') {
      const p = clamp(this.stateTimer / BOSS.chargeWindup, 0, 1);
      chargeLean = -0.2 * p;
      chargeDrop = 0.12 * p;
      chargeTwist = Math.sin(this.animTime * 22) * 0.03 * p;
    } else if (this.state === 'chargeDash') {
      chargeLean = 0.5;
      chargeDrop = -0.08;
    } else if (this.state === 'chargeRecover') {
      const r = clamp(this.stateTimer / this.chargeRecoverTime, 0, 1);
      chargeLean = 0.35 * (1 - r);
      chargeDrop = -0.04 * (1 - r);
    }
    if (this.activeHammer === 'L') {
      m.leftArm.rotation.x = armLift;
      m.hammerL.rotation.x = hammerRot;
      m.rightArm.rotation.x = -swing * 0.35;
      m.hammerR.rotation.x = 0;
    } else {
      m.rightArm.rotation.x = armLift;
      m.hammerR.rotation.x = hammerRot;
      m.leftArm.rotation.x = -swing * 0.35;
      m.hammerL.rotation.x = 0;
    }
    if (this.reelBlend > 0.01) {
      m.leftArm.rotation.x = (-0.7 + reelPulse * 0.35) * this.reelBlend;
      m.rightArm.rotation.x = (-0.7 - reelPulse * 0.35) * this.reelBlend;
    }
    if (this.state === 'chargeWindup') {
      m.leftArm.rotation.x = 0.35;
      m.rightArm.rotation.x = 0.35;
      m.hammerL.rotation.x = 0.3;
      m.hammerR.rotation.x = 0.3;
    } else if (this.state === 'chargeDash') {
      const pump = Math.sin(this.animTime * 22) * 0.45;
      m.leftArm.rotation.x = -1.15 + pump;
      m.rightArm.rotation.x = -1.15 - pump;
      m.hammerL.rotation.x = 0.55;
      m.hammerR.rotation.x = 0.55;
    }
    const chargeRun = this.state === 'chargeDash' ? Math.sin(this.animTime * 22) * 0.7 : 0;
    m.leftLeg.rotation.x = swing + legBend + chargeRun;
    m.rightLeg.rotation.x = -swing + legBend - chargeRun;

    // 甩钩发力：身体转向让尾巴指向目标，上身拧转、后仰蓄力、发射时前压甩出
    let twist = 0;
    let lean = 0;
    let lunge = 0;
    let tailSwing = 0;
    if (this.state === 'hookWindup') {
      const p = clamp(this.stateTimer / this.hookWindupDuration(), 0, 1);
      twist = -0.55 * p;
      lean = -0.1 * p;
      lunge = -0.14 * p;
      tailSwing = -0.5 * p;
    } else if (this.state === 'hookFire') {
      const k = Math.exp(-this.stateTimer * 6);
      twist = 0.5 * k;
      lean = -0.16 * k;
      lunge = 0.34 * k;
      tailSwing = 0.48 * k;
    } else if (this.state === 'hookRecover') {
      twist = -0.12 * Math.max(0, 1 - this.stateTimer / 0.6);
    }
    if (this.reelBlend > 0.01) {
      const b = this.reelBlend;
      twist = twist * (1 - b) + (0.12 + reelPulse * 0.05) * b;
      lean = lean * (1 - b) + 0.14 * b;
      lunge = lunge * (1 - b) - 0.12 * b;
      tailSwing = tailSwing * (1 - b) + 0.2 * b;
    }
    m.body.rotation.y = damp(m.body.rotation.y, twist + hammerTwist + chargeTwist, 12, dt);
    m.body.rotation.x = damp(m.body.rotation.x, lean + hammerLean + chargeLean, 10, dt);
    m.body.position.z = damp(m.body.position.z, lunge, 12, dt);
    m.body.position.y = bob + hammerBodyDrop + chargeDrop;
    m.leftLeg.rotation.y = -m.body.rotation.y * 0.75;
    m.rightLeg.rotation.y = -m.body.rotation.y * 0.75;
    const headAim =
      this.state === 'hookWindup'
        ? clamp(angleDelta(this.yaw, this.hookAimYaw()), -1.0, 1.0)
        : 0;
    m.head.rotation.y = damp(m.head.rotation.y, headAim, 8, dt);

    // 尾巴：蓄力时逐渐拉直并指向目标，发射瞬间整条尾巴用力甩动
    const hookP = clamp(this.stateTimer / this.hookWindupDuration(), 0, 1);
    const straighten =
      this.state === 'hookWindup'
        ? hookP
        : this.state === 'hookFire'
          ? 1
          : this.state === 'hookRecover'
            ? Math.max(0, 1 - this.stateTimer / 0.6)
            : 0;
    const tailRaise = this.state === 'hookWindup' ? 0.25 + hookP * 0.4 : 0.1 * this.reelBlend;
    const whip =
      this.state === 'hookWindup'
        ? 0.16 * hookP
        : this.state === 'hookFire'
          ? 0.6 * Math.exp(-this.stateTimer * 5)
          : 0;
    const coil = Math.max(straighten * (1 - 0.5 * this.reelBlend), 0.42 * this.reelBlend);
    m.tail.rotation.x = damp(m.tail.rotation.x, tailRaise, 8, dt);
    m.tail.rotation.y = damp(m.tail.rotation.y, tailSwing + Math.sin(this.animTime * 1.6) * 0.12, 10, dt);
    m.tailTip.rotation.x = Math.sin(this.animTime * 2.1) * 0.12;
    m.tailSegments.forEach((seg, i) => {
      const baseYaw = i === 0 ? 0 : 0.12;
      seg.rotation.y =
        baseYaw * (1 - coil) + Math.sin(this.animTime * 11 + i * 0.9) * (whip + Math.abs(reelPulse) * 0.06);
      seg.rotation.z = Math.sin(this.animTime * 7 + i * 0.7) * (whip * 0.35 + this.reelBlend * 0.05);
    });

    // 眼睛闪烁（暴怒后更亮、偏橙）
    if (this.enrageLevel > 0) {
      const heat = (Math.sin(this.animTime * 9) + 1) * 0.5;
      m.eyeMat.color.setRGB(1, 0.45 + heat * 0.3, 0.08 + heat * 0.1);
    } else {
      m.eyeMat.color.setRGB(0.78, 0.12 + Math.sin(this.animTime * 5) * 0.05, 0.08);
    }

    // 下颌
    if (
      this.state === 'hammerWindup' ||
      this.state === 'hookWindup' ||
      this.state === 'chargeWindup' ||
      this.state === 'chargeDash'
    ) {
      m.jaw.position.y = -0.34 - (this.state === 'chargeDash' ? 0.1 : Math.sin(this.animTime * 8) * 0.05);
    } else {
      m.jaw.position.y = -0.34;
    }

    // 钩爪与尾尖静态钩：甩钩期间由飞行的钩爪替代
    this.hook.group.visible = this.hookRuntime.active;
    m.tailHook.visible = !this.hookRuntime.active;
  }
}
