import * as THREE from 'three';
import { BOSS, ROOM } from '../config';
import type { PhaseIndex } from '../config';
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
  | 'smashApproach'
  | 'hookWindup'
  | 'hookFire'
  | 'hookRecover';

export interface BossHooks {
  onSound: (
    kind: 'step' | 'gear' | 'hammerWindup' | 'hammerImpact' | 'hookWindup' | 'hookLaunch' | 'hookHit'
  ) => void;
  onHammerStun: (player: Player) => void;
  onHammerSlam: (x: number, z: number, tableIndices: number[]) => void;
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
  weightStacks = 0;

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

  private hookCooldown = 7;
  private hammerCooldown = 1.5;
  private smashCooldown = 16;
  private hookTarget: HookTarget | null = null;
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
  private stagnant = 0;

  private hammerRing: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial };
  private hookRing: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial };
  private effects = new THREE.Group();
  private shockwaves: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number }[] = [];
  private stepTimer = 0;
  private gearTimer = 0;
  private animTime = 0;
  private lastHookOrigin = new THREE.Vector3(0, 1.6, 0);

  constructor(room: DungeonRoom, hooks: BossHooks) {
    this.room = room;
    this.hooks = hooks;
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
    this.hookCooldown = Math.min(this.hookCooldown, BOSS.hookCooldown[Math.min(phase, 2)]);
  }

  addWeight(): void {
    this.weightStacks = Math.min(BOSS.maxWeightStacks, this.weightStacks + 1);
  }

  enrage(): void {
    this.hookCooldown = Math.min(this.hookCooldown, 2);
    this.smashCooldown = 2;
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
    const weight = 1 - BOSS.weightSpeed * this.weightStacks;
    const phaseFactor = this.phase >= 2 ? 1.08 : 1;
    return weight * phaseFactor;
  }

  private turnFactor(): number {
    return 1 - BOSS.weightTurn * this.weightStacks;
  }

  private cooldownForPhase(): number {
    return BOSS.hookCooldown[Math.min(this.phase, 2)] * (1 + BOSS.weightRetract * this.weightStacks);
  }

  /** 制造声响吸引 Boss */
  hear(x: number, z: number, strength = 1): void {
    if (this.state === 'hammerWindup' || this.state === 'hammerStrike' || this.state === 'hookWindup' || this.state === 'hookFire') {
      return;
    }
    const d = dist2D(this.position.x, this.position.z, x, z);
    if (d > 16 * strength) return;
    if (this.targetId >= 0 && this.state === 'chase') return;
    this.noiseTarget = new THREE.Vector3(x, 0, z);
    if (this.state !== 'smashApproach') this.setState('investigate');
  }

  private setState(state: BossState): void {
    this.state = state;
    this.stateTimer = 0;
  }

  // ------------------------------------------------------------------ 主更新
  update(dt: number, players: Player[]): void {
    this.time += dt;
    this.animTime += dt;
    this.stateTimer += dt;
    this.hookCooldown -= dt;
    this.hammerCooldown -= dt;
    this.smashCooldown -= dt;

    this.updatePerception(dt, players);
    this.updatePickingPatrol(dt);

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
        this.updateHammerWindup(players);
        break;
      case 'hammerStrike':
        this.speed = 0;
        this.updateHammerStrike();
        break;
      case 'hammerRecover':
        this.speed = 0;
        this.updateHammerRecover();
        break;
      case 'smashApproach':
        this.updateSmashApproach(dt);
        break;
      case 'hookWindup':
        this.speed = 0;
        this.turnToward(this.hookAimYaw(), dt, 1.2);
        this.updateHookWindup();
        break;
      case 'hookFire':
        this.speed = 0;
        break;
      case 'hookRecover':
        this.speed = 0;
        if (this.stateTimer > 0.6) this.setState('chase');
        break;
    }

    this.updateHookFlight(dt, players);
    this.updateMovement(dt, players);
    this.updateVisuals(dt);
    this.updateEffects(dt);
  }

  // ------------------------------------------------------------------ 感知与巡逻
  private updatePerception(dt: number, players: Player[]): void {
    if (this.state === 'hammerWindup' || this.state === 'hammerStrike' || this.state === 'hookWindup' || this.state === 'hookFire') {
      return;
    }
    let best: Player | null = null;
    let bestScore = Infinity;
    for (const p of players) {
      if (!p.alive) continue;
      const surfacing = p.state.mode === 'water' && p.state.atSurface;
      if (p.state.mode !== 'floor' && !surfacing) continue;
      const dx = p.state.position.x - this.position.x;
      const dz = p.state.position.z - this.position.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > 12) continue;
      const angle = Math.atan2(dx, dz);
      if (Math.abs(angleDelta(this.yaw, angle)) > 1.05) continue;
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
      if (this.lostTimer > 3.2) {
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
    this.patrolWait = 4 + Math.random() * 3;
  }

  private updatePatrol(dt: number): void {
    const d = dist2D(this.position.x, this.position.z, this.patrolTarget.x, this.patrolTarget.z);
    if (d < 1.4) {
      this.speed = 0;
      this.patrolWait -= dt;
      return;
    }
    this.moveToward(this.patrolTarget.x, this.patrolTarget.z, 2.4, dt);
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
    this.moveToward(this.noiseTarget.x, this.noiseTarget.z, 3.6, dt);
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
    this.setState('hammerWindup');
    this.stateTimer = 0;
    this.hookTarget = null;
    this.hooks.onSound('hammerWindup');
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

  private updateHammerWindup(players: Player[]): void {
    const p = clamp(this.stateTimer / BOSS.hammerWindup, 0, 1);
    const fx = this.position.x + Math.sin(this.yaw) * 2.0;
    const fz = this.position.z + Math.cos(this.yaw) * 2.0;
    this.hammerRing.mesh.position.set(fx, 0.05, fz);
    this.hammerRing.mesh.visible = true;
    const scale = 1 + p * 2.0;
    this.hammerRing.mesh.scale.setScalar(scale);
    this.hammerRing.mat.opacity = 0.35 + p * 0.5;

    if (this.stateTimer >= BOSS.hammerWindup) {
      this.hammerRing.mesh.visible = false;
      this.setState('hammerStrike');
      this.doHammerStrike(players);
    }
  }

  private doHammerStrike(players: Player[]): void {
    const impactX = this.position.x + Math.sin(this.yaw) * 2.1;
    const impactZ = this.position.z + Math.cos(this.yaw) * 2.1;
    this.hooks.onSound('hammerImpact');
    this.spawnShockwave(impactX, impactZ);

    for (const p of players) {
      if (!p.alive) continue;
      const s = p.state;
      const isExposedSurface = s.mode === 'water' && s.atSurface;
      if (s.mode !== 'floor' && !isExposedSurface) continue;
      const dx = s.position.x - this.position.x;
      const dz = s.position.z - this.position.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      const range = isExposedSurface ? BOSS.hammerRange + 1.6 : BOSS.hammerRange;
      if (d > range) continue;
      const angle = Math.atan2(dx, dz);
      if (Math.abs(angleDelta(this.yaw, angle)) > BOSS.hammerArc) continue;
      this.hooks.onHammerStun(p);
    }

    const tables: number[] = [];
    this.room.tables.forEach((table) => {
      if (table.destroyed) return;
      const d = dist2D(impactX, impactZ, table.center.x, table.center.z);
      if (d < 2.7) tables.push(table.index);
    });
    this.smashTarget = -1;
    this.hooks.onHammerSlam(impactX, impactZ, tables);
    this.hammerCooldown = 3.4;
  }

  private updateHammerStrike(): void {
    if (this.stateTimer > 0.32) {
      this.setState('hammerRecover');
    }
  }

  private updateHammerRecover(): void {
    if (this.stateTimer >= BOSS.hammerRecover) {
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

  private buildHookTarget(p: Player): HookTarget | null {
    const point = this.playerPoint(p);
    if (p.state.mode === 'floor' || p.state.mode === 'stunned') {
      if (p.state.mode === 'stunned' && p.state.position.y < ROOM.waterY - 0.6) {
        const lid = this.room.nearestOpenLid(p.state.position.x, p.state.position.z, 2.4);
        if (!lid) return null;
        return {
          player: p,
          viaLid: lid.index,
          points: [this.getHookOrigin(), { x: lid.center.x, y: ROOM.waterY + 0.05, z: lid.center.z }, point],
        };
      }
      return { player: p, viaLid: -1, points: [this.getHookOrigin(), point] };
    }

    if (p.state.mode === 'water') {
      const lid = this.room.nearestOpenLid(p.state.position.x, p.state.position.z, ROOM.holeRadius + 1.2);
      if (!lid) return null;
      return {
        player: p,
        viaLid: lid.index,
        points: [this.getHookOrigin(), { x: lid.center.x, y: ROOM.waterY + 0.05, z: lid.center.z }, point],
      };
    }
    return null;
  }

  private pickHookTarget(players: Player[]): HookTarget | null {
    let stunned: HookTarget | null = null;
    let stunnedDist = Infinity;
    let nearLid: HookTarget | null = null;
    let nearLidDist = Infinity;
    let floor: HookTarget | null = null;
    let floorDist = Infinity;

    for (const p of players) {
      if (!p.alive) continue;
      const built = this.buildHookTarget(p);
      if (!built) continue;
      const d = dist2D(this.position.x, this.position.z, p.state.position.x, p.state.position.z);
      if (p.state.mode === 'stunned') {
        if (d < stunnedDist) {
          stunnedDist = d;
          stunned = built;
        }
      } else if (p.state.mode === 'water') {
        if (d < nearLidDist) {
          nearLidDist = d;
          nearLid = built;
        }
      } else {
        if (d < floorDist) {
          floorDist = d;
          floor = built;
        }
      }
    }
    return stunned ?? nearLid ?? floor;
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

  private updateHookWindup(): void {
    const p = clamp(this.stateTimer / BOSS.hookWindup, 0, 1);
    this.hookRing.mat.opacity = 0.3 + p * 0.6;
    this.hookRing.mesh.scale.setScalar(0.8 + p * 0.5);
    if (this.stateTimer >= BOSS.hookWindup) {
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
    this.hookRuntime = {
      active: true,
      points,
      segment: 0,
      t: 0,
      speed: BOSS.hookSpeed * (1 - BOSS.weightRetract * this.weightStacks * 0.5),
      targetId: this.hookTarget.player.state.id,
      retracting: false,
      head: { ...points[0] },
      hit: false,
    };
    this.hook.group.visible = true;
    this.setState('hookFire');
    this.hookCooldown = this.cooldownForPhase();
    this.hooks.onSound('hookLaunch');
  }

  private updateHookFlight(dt: number, players: Player[]): void {
    if (!this.hookRuntime.active) return;
    const hook = this.hookRuntime;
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
          hook.retracting = true;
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
          hook.retracting = true;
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
    this.updateHookVisual();
  }

  private checkHookHit(players: Player[]): boolean {
    const hook = this.hookRuntime;
    for (const p of players) {
      if (!p.alive) continue;
      const center = this.playerPoint(p);
      const d = Math.hypot(hook.head.x - center.x, hook.head.y - center.y, hook.head.z - center.z);
      if (d > 0.78) continue;
      hook.hit = true;
      hook.retracting = true;
      const blocked = p.state.id !== hook.targetId;
      this.hooks.onHookHit(p, blocked, hook.targetId);
      this.hooks.onSound('hookHit');
      this.setState('hookRecover');
      return true;
    }
    return false;
  }

  private finishHook(): void {
    this.hookRuntime.active = false;
    this.hook.group.visible = false;
    this.hookTarget = null;
    if (this.state === 'hookFire') this.setState('hookRecover');
  }

  private updateHookVisual(): void {
    const hook = this.hookRuntime;
    if (!hook.active) {
      this.hook.group.visible = false;
      return;
    }
    this.hook.group.visible = true;
    const headPos = new THREE.Vector3(hook.head.x, hook.head.y, hook.head.z);
    const origin = this.lastHookOrigin;
    const dir = new THREE.Vector3().subVectors(headPos, origin);
    const len = dir.length();
    this.hook.head.position.copy(headPos);
    if (len > 0.05) {
      this.hook.head.lookAt(origin);
    }
    this.hook.line.position.copy(origin).addScaledVector(dir, 0.5);
    this.hook.line.scale.set(1, Math.max(0.01, len), 1);
    this.hook.line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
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
    const desired = Math.atan2(dx, dz);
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

    // 障碍推挤
    this.room.resolveObstacles(this.position, 1.15);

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
    m.leftLeg.rotation.x = swing;
    m.rightLeg.rotation.x = -swing;
    m.body.position.y = Math.abs(Math.sin(cycle * 2)) * (moving ? 0.08 : 0.015);

    // 手臂与锤
    let raise = 0;
    if (this.state === 'hammerWindup') raise = clamp(this.stateTimer / BOSS.hammerWindup, 0, 1);
    else if (this.state === 'hammerStrike') raise = -0.35;
    const armLift = raise > 0 ? -2.25 * raise : -0.1;
    const strikeDrop = this.state === 'hammerStrike' ? 1.15 : 0;
    if (this.activeHammer === 'L') {
      m.leftArm.rotation.x = armLift + strikeDrop;
      m.rightArm.rotation.x = -swing * 0.35;
      m.hammerL.rotation.x = 0;
    } else {
      m.rightArm.rotation.x = armLift + strikeDrop;
      m.leftArm.rotation.x = -swing * 0.35;
      m.hammerR.rotation.x = 0;
    }

    // 尾巴
    const tailRaise = this.state === 'hookWindup' ? 0.35 + clamp(this.stateTimer / BOSS.hookWindup, 0, 1) * 0.5 : 0;
    m.tail.rotation.x = damp(m.tail.rotation.x, -tailRaise, 8, dt);
    m.tail.rotation.y = Math.sin(this.animTime * 1.6) * 0.18;
    m.tailTip.rotation.x = Math.sin(this.animTime * 2.1) * 0.12;

    // 眼睛闪烁
    m.eyeMat.color.setRGB(1, 0.18 + Math.sin(this.animTime * 5) * 0.08, 0.12);

    // 下颌
    if (this.state === 'hammerWindup' || this.state === 'hookWindup') {
      m.jaw.position.y = -0.34 - Math.sin(this.animTime * 8) * 0.05;
    } else {
      m.jaw.position.y = -0.34;
    }

    // 钩爪可见
    if (!this.hookRuntime.active) {
      this.hook.group.visible = false;
    }
  }
}
