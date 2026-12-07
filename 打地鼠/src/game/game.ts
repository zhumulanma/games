import * as THREE from 'three';
import { BOSS, DIFFICULTIES, PHASE_NAMES, PLAYER, ROLES, ROOM, ROUND, SCORE, SKILLS } from '../config';
import type { DifficultyDef, PhaseIndex, RoleId, SkillDef } from '../config';
import type { InteractTarget } from '../types';
import { clamp, dist2D, formatTime } from '../utils';
import { AudioEngine } from '../audio';
import { Input } from '../input';
import { DungeonRoom } from '../scene/room';
import { Boss } from './boss';
import { BotController, type BotContext } from './bot';
import { Player, staminaSpeedFactor } from './player';
import type { UI, RankRow } from '../ui/ui';
import type { EliminationReason } from '../types';

interface GameDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  input: Input;
  audio: AudioEngine;
  ui: UI;
}

const BOT_NAMES = ['老铆', '小铃', '阿灶'];
const BOT_ROLES: RoleId[] = ['mechanic', 'doctor', 'cook'];

export class Game {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private input: Input;
  private audio: AudioEngine;
  private ui: UI;

  private room: DungeonRoom;
  private boss!: Boss;
  private players: Player[] = [];
  private bots: BotController[] = [];
  private local!: Player;

  private roundDuration = 600;
  private durationIndex = 0;
  private difficultyIndex = 1;
  private selectedRole: RoleId = 'diver';
  private timeLeft = 600;
  private elapsed = 0;
  private phase: PhaseIndex = 0;
  private gateOpen = false;
  private extractionWindow = -1;
  private roundActive = false;
  private ended = false;
  private paused = false;
  private everLocked = false;
  private extractionOrder = 0;
  /** 距离上次减员的时间，用于触发鼠王暴怒 */
  private noDeathTime = 0;
  /** 已触发的暴怒等级，避免重复提示 */
  private enrageStageApplied = 0;

  private camYaw = 0;
  private camPitch = 0.24;
  private camDist = 5.4;
  private shake = 0;
  private spectateId = -1;
  private spectateSnap = false;
  private menuTime = 0;
  private lastUnderwater = false;

  private currentInteract: InteractTarget = { kind: null, id: -1, label: '', hold: false };
  private healHold = 0;
  private healTargetId = -1;
  private switchHold = 0;
  private switchLockIndex = -1;
  private extractHold = 0;
  private dragDistance = 0;
  private dragDir = { x: 0, z: 1 };
  private actionStart = new THREE.Vector3();
  private actionEnd = new THREE.Vector3();
  private actionTable = -1;

  constructor(deps: GameDeps) {
    this.scene = deps.scene;
    this.camera = deps.camera;
    this.input = deps.input;
    this.audio = deps.audio;
    this.ui = deps.ui;

    this.room = new DungeonRoom();
    this.scene.add(this.room.group);
    this.createBoss();

    this.ui.onStart = (durationIdx, difficultyIdx) => this.startRound(durationIdx, difficultyIdx);
    this.ui.onRestart = () => this.startRound(this.durationIndex, this.difficultyIndex);
    this.ui.onMenu = () => this.showMenu();
    this.ui.onResumeClick = () => this.input.requestLock();
    this.ui.onSoundToggle = (on) => this.audio.setEnabled(on);

    this.setMenuCamera();
  }

  private get difficulty(): DifficultyDef {
    return DIFFICULTIES[this.difficultyIndex];
  }

  // ------------------------------------------------------------------ 生命周期
  startRound(durationIndex: number, difficultyIndex = 1): void {
    this.durationIndex = durationIndex;
    this.difficultyIndex = clamp(difficultyIndex, 0, DIFFICULTIES.length - 1);
    this.selectedRole = this.ui.getSelectedRole();
    this.roundDuration = ROUND.durations[durationIndex]?.seconds ?? 600;
    this.timeLeft = this.roundDuration;
    this.elapsed = 0;
    this.phase = 0;
    this.gateOpen = false;
    this.extractionWindow = -1;
    this.roundActive = true;
    this.ended = false;
    this.paused = false;
    this.everLocked = false;
    this.extractionOrder = 0;
    this.noDeathTime = 0;
    this.enrageStageApplied = 0;
    this.switchHold = 0;
    this.switchLockIndex = -1;
    this.extractHold = 0;
    this.currentInteract = { kind: null, id: -1, label: '', hold: false };
    this.dragDistance = 0;
    this.spectateId = -1;
    this.spectateSnap = false;
    this.shake = 0;

    this.room.reset();
    this.room.setGateOpen(false);
    this.setupPlayers();
    this.createBoss();

    this.ui.hideStart();
    this.ui.clearToasts();
    this.ui.showHud();
    const localRole = ROLES[this.local.state.role];
    this.ui.setRoleTag(`${localRole.name} · ${localRole.perk}`);
    this.ui.setExtraction(null);
    this.ui.setSpectate(null);
    this.ui.setPrompt(null);
    this.ui.setPaused(false);
    this.ui.updateBossState('巡视', false);

    this.audio.init();
    this.audio.startAmbience();
    this.audio.setUnderwater(true);
    this.lastUnderwater = true;

    this.ui.toast('先下潜找到洞口旁的开关，长按 E 打开洞盖换气', 'info');
    this.ui.toast(
      `被大锤击晕后 ${this.difficulty.stunTime} 秒内未被医生救治会死亡；其他队友可长按 E 拖到安全位置`,
      'warn'
    );

    this.camYaw = 0;
    this.camPitch = 0.24;
    this.camDist = 5.4;
    this.input.requestLock();
  }

  showMenu(): void {
    this.roundActive = false;
    this.ended = false;
    this.paused = false;
    this.spectateSnap = false;
    this.ui.showStart();
    this.ui.setExtraction(null);
    this.ui.setSpectate(null);
    this.ui.setPrompt(null);
    this.ui.setUnderwater(false);
    this.ui.setPaused(false);
    this.audio.hookReelStop();
    this.audio.stopAmbience();
    this.input.releaseLock();
    this.setMenuCamera();
  }

  private setMenuCamera(): void {
    this.camera.position.set(10, 5.5, 10);
    this.camera.lookAt(0, 1.6, 0);
  }

  // ------------------------------------------------------------------ 角色与 Boss
  private setupPlayers(): void {
    for (const p of this.players) {
      this.scene.remove(p.model.group);
    }
    this.players = [];
    this.bots = [];

    for (let i = 0; i < 1 + ROUND.botCount; i++) {
      const angle = (i / (1 + ROUND.botCount)) * Math.PI * 2 + 0.25;
      const radius = 4.2 + (i % 2) * 1.4;
      const spawn = {
        x: Math.cos(angle) * radius,
        y: -3.3 - (i % 3) * 0.5,
        z: Math.sin(angle) * radius,
      };
      const role: RoleId = i === 0 ? this.selectedRole : BOT_ROLES[i - 1] ?? 'cook';
      const roleDef = ROLES[role];
      const name = i === 0 ? `你·${roleDef.name}` : `${BOT_NAMES[i - 1]}·${roleDef.name}`;
      const player = new Player(i, name, roleDef.color, i !== 0, spawn, role);
      player.setDrainMultiplier(this.difficulty.playerDrain);
      player.state.yaw = Math.random() * Math.PI * 2;
      this.players.push(player);
      this.scene.add(player.model.group);
      if (i === 0) {
        this.local = player;
      } else {
        this.bots.push(new BotController(player));
      }
    }
  }

  private createBoss(): void {
    if (this.boss) {
      this.scene.remove(this.boss.root);
    }
    this.boss = new Boss(this.room, {
      onSound: (kind) => {
        switch (kind) {
          case 'step':
            this.audio.bossStep();
            break;
          case 'gear':
            this.audio.switchRatchet();
            break;
          case 'hammerWindup':
            this.audio.hammerWindup();
            break;
          case 'hammerImpact':
            this.audio.hammerImpact();
            break;
          case 'hookWindup':
            this.audio.hookWindup();
            break;
          case 'hookCastWater':
            this.audio.hookCastWater();
            break;
          case 'hookCastFloor':
            this.audio.hookCastFloor();
            break;
          case 'hookHit':
            this.audio.hookRetract();
            break;
          case 'hookReelStart':
            this.audio.hookReelStart();
            break;
          case 'hookReelStop':
            this.audio.hookReelStop();
            break;
        }
      },
      onHammerStun: (player) => {
        if (!player.alive) return;
        player.applyStun(this.difficulty.stunTime);
        this.audio.stun();
        if (player === this.local) this.shake = Math.max(this.shake, 0.55);
        this.ui.toast(
          `${player.state.name} 被大锤击晕，${this.difficulty.stunTime} 秒内需要医生救治`,
          'danger'
        );
      },
      onChargeStart: (target) => {
        this.audio.bossLaugh();
        this.ui.toast(`鼠王锁定 ${target.state.name} 所在的人群，发动野蛮冲撞！`, 'danger');
        this.shake = Math.max(this.shake, 0.25);
      },
      onChargeKnockdown: (player) => {
        if (!player.alive) return;
        player.applyKnockdown(this.difficulty.chargeKnockdown);
        this.audio.bossStep();
        if (player === this.local) this.shake = Math.max(this.shake, 0.4);
        this.ui.toast(`${player.state.name} 被撞倒，短暂僵直`, 'warn');
      },
      onHammerSlam: (x, z, tables) => {
        for (const idx of tables) {
          if (this.room.damageTable(idx)) {
            this.ui.toast(`${this.room.tableName(idx)}侧食物桌被砸毁`, 'warn');
          }
        }
        for (const p of this.players) {
          if (!p.alive || p.state.mode !== 'water') continue;
          const d = dist2D(p.state.position.x, p.state.position.z, x, z);
          if (d < 5.5) {
            p.state.stamina = clamp(p.state.stamina - 5, 0, PLAYER.maxStamina);
            if (Math.random() < 0.4) this.audio.bubble();
          }
        }
        const dLocal = dist2D(this.local.state.position.x, this.local.state.position.z, x, z);
        this.shake = Math.max(this.shake, clamp(0.5 - dLocal * 0.04, 0, 0.5));
      },
      onHookHit: (player, blocked, targetId) => {
        const target = this.players.find((p) => p.state.id === targetId);
        if (blocked) {
          player.state.score.blocks += SCORE.blockHook;
          this.ui.toast(
            `${player.state.name} 挡下鱼钩，被拖向鼠王，救下了${target ? target.state.name : '队友'}`,
            'warn'
          );
        } else {
          this.ui.toast(`${player.state.name} 被鱼钩勾住，正被拖向鼠王`, 'danger');
        }
      },
    }, this.difficulty);
    this.boss.setPhase(this.phase);
    this.scene.add(this.boss.root);
  }

  // ------------------------------------------------------------------ 主循环
  update(dt: number): void {
    const clamped = Math.min(dt, 0.05);

    if (this.roundActive && !this.ended) {
      if (this.input.isLocked()) {
        this.everLocked = true;
        if (this.paused) {
          this.paused = false;
          this.ui.setPaused(false);
        }
      } else if (this.everLocked && !this.paused) {
        this.paused = true;
        this.ui.setPaused(true);
      }
    }

    if (this.paused) {
      this.input.endFrame();
      return;
    }

    if (!this.roundActive) {
      if (!this.ended) this.updateMenu(clamped);
      this.input.endFrame();
      return;
    }

    if (this.ended) {
      this.input.endFrame();
      return;
    }

    this.elapsed += clamped;
    this.updatePhase();
    this.updateEnrage(clamped);

    if (this.timeLeft > 0) {
      this.timeLeft = Math.max(0, this.timeLeft - clamped);
      if (this.timeLeft <= 0) this.openGate(false);
    }
    if (this.extractionWindow >= 0) {
      this.extractionWindow -= clamped;
      if (this.extractionWindow <= 0) {
        this.endRound();
        this.input.endFrame();
        return;
      }
    }

    this.updateLocal(clamped);

    const botCtx: BotContext = {
      room: this.room,
      boss: this.boss,
      players: this.players,
      gateOpen: this.gateOpen,
      phase: this.phase,
      elapsed: this.elapsed,
      toggleLid: (index, bot) => this.toggleLid(index, bot),
      extract: (p) => this.extractPlayer(p),
      credit: (p, key, amount) => this.credit(p, key, amount),
      eatFood: (index) => this.room.consumeFood(index),
      addWinch: (index, amount, actor) => this.addWinch(index, amount, actor),
      heal: (doctor, victim) => this.healPlayer(doctor, victim),
    };    for (const bot of this.bots) bot.update(clamped, botCtx);

    this.updateStunTimers(clamped);
    this.updateVitals(clamped);
    this.boss.update(clamped, this.players);
    this.room.update(clamped, this.gateOpen);
    this.updateExtraction(clamped);

    for (const p of this.players) {
      p.updateVisual(clamped, this.camYaw);
    }

    this.updateCamera(clamped);
    this.updateHud(clamped);

    if (this.players.every((p) => !p.alive)) {
      this.endRound();
    }

    this.input.endFrame();
  }

  private updateMenu(dt: number): void {
    this.menuTime += dt;
    this.room.update(dt, false);
    const angle = this.menuTime * 0.12;
    this.camera.position.set(Math.cos(angle) * 10.5, 5.4, Math.sin(angle) * 10.5);
    this.camera.lookAt(0, 1.8, 0);
    this.ui.setUnderwater(false);
  }

  private updatePhase(): void {
    const ratio = this.elapsed / this.roundDuration;
    let next: PhaseIndex = 0;
    if (this.gateOpen) next = 3;
    else if (ratio >= 0.7) next = 2;
    else if (ratio >= 0.3) next = 1;
    if (next !== this.phase) {
      this.phase = next;
      this.boss.setPhase(next);
      this.audio.phaseChange();
      if (next === 1) this.ui.toast('鼠王进入饥饿期，开始砸毁食物桌', 'warn');
      if (next === 2) this.ui.toast('鼠王进入狂暴期，鱼钩更快，但它转身依旧缓慢', 'danger');
      if (next === 3) this.ui.toast('最后撤离阶段，冲向撤离区！', 'success');
    }
  }

  private openGate(early: boolean): void {
    if (this.gateOpen) {
      if (!early && this.extractionWindow < 0) this.extractionWindow = ROUND.extractWindow;
      return;
    }
    this.gateOpen = true;
    this.room.setGateOpen(true);
    this.audio.gateAlarm();
    if (early) {
      this.boss.enrage();
      this.enrageStageApplied = Math.max(this.enrageStageApplied, 1);
      this.noDeathTime = 0;
      this.ui.toast('三台绞盘全部启动，逃生梯提前开启！鼠王被激怒', 'success');
    } else {
      this.extractionWindow = ROUND.extractWindow;
      this.ui.toast('救援闸门开启！14 秒内进入撤离区', 'success');
    }
    this.phase = 3;
    this.boss.setPhase(3);
  }

  /** 队伍长时间没有减员时，鼠王会逐级暴怒加压 */
  private updateEnrage(dt: number): void {
    this.noDeathTime += dt;
    if (this.gateOpen || this.enrageStageApplied >= BOSS.enrageMaxLevel) return;
    const scale = this.difficulty.enrageTimeScale;
    const need =
      (this.enrageStageApplied === 0 ? BOSS.enrageNoDeathTime : BOSS.enrageNoDeathTime2) * scale;
    if (this.noDeathTime < need) return;
    this.enrageStageApplied += 1;
    this.noDeathTime = 0;
    this.boss.enrage();
    this.audio.phaseChange();
    this.audio.bossLaugh();
    this.shake = Math.max(this.shake, 0.35);
    this.ui.toast(
      this.enrageStageApplied === 1
        ? '鼠王暴怒：队伍久未减员，它开始提速并缩短攻击间隔！'
        : '鼠王彻底疯狂：暴怒升级，脚步与攻击更快！',
      'danger'
    );
  }

  // ------------------------------------------------------------------ 本地玩家控制
  private updateLocal(dt: number): void {
    const p = this.local;
    const s = p.state;
    if (!p.alive) {
      s.speed = 0;
      return;
    }

    if (s.mode === 'stunned' || s.mode === 'knocked' || s.mode === 'hooked' || s.beingDragged) {
      s.speed = 0;
      if ((s.mode === 'stunned' || s.mode === 'knocked') && s.draggingId !== null) this.finishLocalDrag();
      return;
    }

    if (s.action) {
      this.updateLocalAction(dt);
      return;
    }

    if (s.draggingId !== null) {
      this.updateLocalDrag(dt);
      return;
    }

    const mouse = this.input.consumeMouse();
    if (this.input.isLocked()) {
      this.camYaw -= mouse.dx * 0.0024;
      this.camPitch = clamp(this.camPitch - mouse.dy * 0.0022, -0.72, 1.1);
    }
    const wheel = this.input.consumeWheel();
    if (wheel !== 0) this.camDist = clamp(this.camDist + wheel * 0.0025, 3.4, 8);

    this.handleSkillInput();

    this.currentInteract = this.findInteract();
    this.handleInteract(dt);
    if (this.currentInteract.kind === 'heal' && this.input.isDown('KeyE')) {
      s.speed = 0;
      return;
    }

    if (s.action) {
      s.speed = 0;
      return;
    }
    if (s.draggingId !== null) {
      this.updateLocalDrag(dt);
      return;
    }

    if (s.mode === 'water') {
      this.updateWaterMovement(dt);
    } else if (s.mode === 'floor') {
      this.updateFloorMovement(dt);
    }
  }

  private handleSkillInput(): void {
    if (!this.input.wasPressed('KeyQ')) return;
    const p = this.local;
    const s = p.state;
    if (!p.alive) return;
    if (s.mode !== 'water' && s.mode !== 'floor') return;
    if (s.action || s.draggingId !== null) return;
    if (s.skillCooldown > 0) return;
    const def = SKILLS[s.role];
    if (s.stamina < def.staminaCost) {
      this.ui.toast(`体力不足：${def.name}需要 ${def.staminaCost} 体力`, 'warn');
      return;
    }
    if (s.oxygen < def.oxygenCost) {
      this.ui.toast(`氧气不足：${def.name}需要 ${def.oxygenCost} 氧气`, 'warn');
      return;
    }
    if (!this.executeSkill(def, p)) return;
    s.stamina = clamp(s.stamina - def.staminaCost, 0, PLAYER.maxStamina);
    s.oxygen = clamp(s.oxygen - def.oxygenCost, 0, PLAYER.maxOxygen);
    s.skillCooldown = def.cooldown;
  }

  private executeSkill(def: SkillDef, p: Player): boolean {
    const s = p.state;
    switch (def.id) {
      case 'breathDash': {
        s.skillActiveTimer = def.duration;
        this.ui.toast(`闭气冲刺！氧气 -${def.oxygenCost}，体力 -${def.staminaCost}`, 'info');
        return true;
      }
      case 'quickLid': {
        let best = -1;
        let bestD = 3.4;
        for (const lid of this.room.lids) {
          const d = dist2D(s.position.x, s.position.z, lid.center.x, lid.center.z);
          if (d < bestD) {
            bestD = d;
            best = lid.index;
          }
        }
        if (best < 0) {
          this.ui.toast('附近没有可操作的洞盖', 'warn');
          return false;
        }
        this.toggleLid(best, p);
        this.ui.toast('应急开合：已切换附近洞盖', 'success');
        return true;
      }
      case 'firstAid': {
        let target: Player | null = null;
        let bestD = 3.2;
        for (const other of this.players) {
          if (other === p || !other.alive || other.state.mode !== 'stunned') continue;
          if (Math.abs(other.state.position.y - s.position.y) > 2) continue;
          const d = dist2D(s.position.x, s.position.z, other.state.position.x, other.state.position.z);
          if (d < bestD) {
            bestD = d;
            target = other;
          }
        }
        if (!target) {
          this.ui.toast('附近没有需要急救的队友', 'warn');
          return false;
        }
        this.healPlayer(p, target);
        return true;
      }
      case 'bait': {
        const fx = -Math.sin(this.camYaw);
        const fz = -Math.cos(this.camYaw);
        let x = s.position.x + fx * 5;
        let z = s.position.z + fz * 5;
        const r = Math.hypot(x, z);
        const maxR = ROOM.radius - 1;
        if (r > maxR) {
          x = (x / r) * maxR;
          z = (z / r) * maxR;
        }
        if (!this.boss.distract(x, z, 3)) {
          this.ui.toast('鼠王正在攻击，诱饵无法吸引它', 'warn');
          return false;
        }
        this.ui.toast('投出诱饵，鼠王被吸引过去', 'success');
        return true;
      }
    }
    return false;
  }

  private movementInput(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    if (this.input.isDown('KeyW')) z += 1;
    if (this.input.isDown('KeyS')) z -= 1;
    if (this.input.isDown('KeyA')) x -= 1;
    if (this.input.isDown('KeyD')) x += 1;
    return { x, z };
  }

  private updateWaterMovement(dt: number): void {
    const s = this.local.state;
    const input = this.movementInput();
    const forwardH = { x: -Math.sin(this.camYaw), z: -Math.cos(this.camYaw) };
    const right = { x: Math.cos(this.camYaw), z: -Math.sin(this.camYaw) };
    const cosPitch = Math.cos(this.camPitch);
    const sinPitch = Math.sin(this.camPitch);

    // 前后移动跟随镜头俯仰，左右平移保持水平
    let vx = forwardH.x * input.z * cosPitch + right.x * input.x;
    let vz = forwardH.z * input.z * cosPitch + right.z * input.x;
    let vy = -sinPitch * input.z;
    if (this.input.isDown('Space')) vy += 1;
    if (this.input.isDown('ControlLeft') || this.input.isDown('ControlRight')) vy -= 1;

    const moving = vx !== 0 || vz !== 0 || vy !== 0;
    const boost = (this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight')) && s.stamina > 0;
    let speed = boost ? PLAYER.swimBoostSpeed : PLAYER.swimSpeed;
    speed *= ROLES[s.role].swim;
    if (s.skillActiveTimer > 0) speed *= SKILLS[s.role].speedMult;
    speed *= staminaSpeedFactor(s.stamina);

    if (moving) {
      const len = Math.hypot(vx, vy, vz) || 1;
      vx /= len;
      vy /= len;
      vz /= len;

      const prevX = s.position.x;
      const prevZ = s.position.z;
      s.position.x += vx * speed * dt;
      s.position.y += vy * speed * dt;
      s.position.z += vz * speed * dt;
      s.yaw = Math.atan2(vx, vz);

      // 高处（接近水面）只能待在开盖洞口正下方，避免横穿金属地板
      if (s.position.y > -1.4 && !this.room.isUnderOpenHole(s.position.x, s.position.z)) {
        const keepX = this.room.isUnderOpenHole(s.position.x, prevZ);
        const keepZ = this.room.isUnderOpenHole(prevX, s.position.z);
        if (keepX) {
          s.position.z = prevZ;
        } else if (keepZ) {
          s.position.x = prevX;
        } else {
          s.position.x = prevX;
          s.position.z = prevZ;
        }
      }

      const radius = Math.hypot(s.position.x, s.position.z);
      const maxR = ROOM.radius - 1.1;
      if (radius > maxR) {
        s.position.x = (s.position.x / radius) * maxR;
        s.position.z = (s.position.z / radius) * maxR;
      }
      // 未开盖区域有金属地板作为“天花板”，只有洞口下方才能露头
      s.position.y = clamp(s.position.y, ROOM.bottomY + 0.9, this.room.waterCeilingY(s.position.x, s.position.z));
      if (s.position.y > -1.4) this.room.resolveObstacles(s.position, PLAYER.bodyRadius);
      s.speed = speed;
    } else {
      s.speed = 0;
      s.position.y = Math.min(s.position.y, this.room.waterCeilingY(s.position.x, s.position.z));
    }
  }

  private updateFloorMovement(dt: number): void {
    const s = this.local.state;
    const input = this.movementInput();
    const forward = { x: -Math.sin(this.camYaw), z: -Math.cos(this.camYaw) };
    const right = { x: Math.cos(this.camYaw), z: -Math.sin(this.camYaw) };
    let dx = forward.x * input.z + right.x * input.x;
    let dz = forward.z * input.z + right.z * input.x;
    const len = Math.hypot(dx, dz);
    const moving = len > 0;
    const sprint = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');
    let speed = moving ? (sprint && s.stamina > 0 ? PLAYER.sprintSpeed : PLAYER.runSpeed) : 0;
    if (s.skillActiveTimer > 0) speed *= SKILLS[s.role].speedMult;
    speed *= staminaSpeedFactor(s.stamina);

    if (moving) {
      dx /= len;
      dz /= len;
      s.position.x += dx * speed * dt;
      s.position.z += dz * speed * dt;
      s.yaw = Math.atan2(dx, dz);
      this.room.resolveObstacles(s.position, PLAYER.bodyRadius);
      s.position.y = 0;
      s.speed = speed;

      // 走到开盖洞口会掉落
      for (const lid of this.room.lids) {
        if (!lid.open) continue;
        if (dist2D(s.position.x, s.position.z, lid.center.x, lid.center.z) < ROOM.holeRadius - 0.25) {
          this.startLocalDrop(lid.index);
          return;
        }
      }
    } else {
      s.speed = 0;
    }
  }

  private updateLocalAction(dt: number): void {
    const s = this.local.state;
    s.actionTimer += dt;
    const t = clamp(s.actionTimer / s.actionTotal, 0, 1);

    if (s.action === 'eat') {
      if (t >= 1) {
        if (this.actionTable >= 0 && this.room.consumeFood(this.actionTable)) {
          const foodMult = ROLES[s.role].food;
          s.stamina = clamp(s.stamina + PLAYER.foodStamina * foodMult, 0, PLAYER.maxStamina);
          this.ui.toast(`进食完成，体力恢复 +${Math.round(PLAYER.foodStamina * foodMult)}`, 'success');
          const table = this.room.tables[this.actionTable];
          this.boss.hear(table.center.x, table.center.z, 0.7 * ROLES[s.role].noise);
        } else {
          this.ui.toast('食物已经没有了', 'warn');
        }
        s.action = null;
        s.actionTimer = 0;
        this.actionTable = -1;
      }
      return;
    }

    if (s.action === 'climb') {
      s.position.x = actionLerp(this.actionStart.x, this.actionEnd.x, t);
      s.position.y = actionLerp(this.actionStart.y, this.actionEnd.y, t);
      s.position.z = actionLerp(this.actionStart.z, this.actionEnd.z, t);
      if (t >= 1) {
        s.mode = 'floor';
        s.position.y = 0;
        s.action = null;
        s.actionTimer = 0;
        this.ui.toast('已爬上金属地板，注意鼠王的大锤', 'info');
      }
      return;
    }

    if (s.action === 'drop') {
      s.position.x = actionLerp(this.actionStart.x, this.actionEnd.x, t);
      s.position.y = actionLerp(this.actionStart.y, this.actionEnd.y, t);
      s.position.z = actionLerp(this.actionStart.z, this.actionEnd.z, t);
      if (t >= 1) {
        s.mode = 'water';
        s.position.y = Math.min(s.position.y, ROOM.waterY - 0.4);
        s.action = null;
        s.actionTimer = 0;
        this.audio.setUnderwater(true);
      }
    }
  }

  private startLocalClimb(lidIndex: number): void {
    const s = this.local.state;
    const lid = this.room.lids[lidIndex];
    this.actionStart.set(s.position.x, s.position.y, s.position.z);
    const radial = Math.hypot(lid.center.x, lid.center.z) || 1;
    this.actionEnd.set(
      lid.center.x + (lid.center.x / radial) * 1.9,
      0,
      lid.center.z + (lid.center.z / radial) * 1.9
    );
    s.mode = 'climb';
    s.action = 'climb';
    s.actionTimer = 0;
    s.actionTotal = PLAYER.climbTime;
    s.speed = 0;
    this.ui.setPrompt(null);
  }

  private startLocalDrop(lidIndex: number): void {
    const s = this.local.state;
    const lid = this.room.lids[lidIndex];
    this.actionStart.set(s.position.x, s.position.y, s.position.z);
    this.actionEnd.set(lid.center.x, -1.8, lid.center.z);
    s.mode = 'drop';
    s.action = 'drop';
    s.actionTimer = 0;
    s.actionTotal = PLAYER.dropTime;
    s.speed = 0;
  }

  private startLocalEat(tableIndex: number): void {
    const s = this.local.state;
    this.actionTable = tableIndex;
    s.action = 'eat';
    s.actionTimer = 0;
    s.actionTotal = PLAYER.eatTime * ROLES[s.role].eat;
    s.speed = 0;
    this.audio.eat();
    const table = this.room.tables[tableIndex];
    this.boss.hear(table.center.x, table.center.z, 0.6 * ROLES[s.role].noise);
  }

  // ------------------------------------------------------------------ 交互
  private findInteract(): InteractTarget {
    const s = this.local.state;
    const none: InteractTarget = { kind: null, id: -1, label: '', hold: false };

    if (s.mode === 'water') {
      // 贴近水面且洞口开启时，优先攀爬
      if (s.position.y > -2.4) {
        const nearLid = this.room.lids.find(
          (l) => l.open && dist2D(s.position.x, s.position.z, l.center.x, l.center.z) < 2.5
        );
        if (nearLid) {
          return { kind: 'climb', id: nearLid.index, label: '按 E 爬上金属地板', hold: false };
        }
      }

      // 开关
      let bestLid = -1;
      let bestDist = 2.9;
      for (const lid of this.room.lids) {
        const sp = this.room.switchPosition(lid.index);
        const d = Math.hypot(s.position.x - sp.x, s.position.y - sp.y, s.position.z - sp.z);
        if (d < bestDist) {
          bestDist = d;
          bestLid = lid.index;
        }
      }
      if (bestLid >= 0) {
        const lid = this.room.lids[bestLid];
        return {
          kind: 'switch',
          id: bestLid,
          label: `长按 E ${lid.open ? '关闭' : '开启'} ${(bestLid + 1).toString().padStart(2, '0')} 号洞盖`,
          hold: true,
          progress: this.switchLockIndex === bestLid ? this.switchHold / this.switchHoldTime() : 0,
        };
      }

      // 水下救治 / 拖拽
      const victim = this.findStunnedNearby(2.6, true);
      if (victim) {
        if (s.role === 'doctor') {
          return {
            kind: 'heal',
            id: victim.state.id,
            label: `长按 E 救治 ${victim.state.name} · 按住 E 并移动可拖拽`,
            hold: true,
            progress: this.healTargetId === victim.state.id ? this.healHold / PLAYER.healTime : 0,
          };
        }
        return { kind: 'drag', id: victim.state.id, label: `长按 E 拖拽 ${victim.state.name}`, hold: true };
      }
      return none;
    }

    if (s.mode === 'floor') {
      if (this.gateOpen && this.inExtractionZone(s.position.x, s.position.z)) {
        return {
          kind: 'extract',
          id: 0,
          label: '撤离区 · 停留即可撤离',
          hold: true,
          progress: this.extractHold / ROUND.extractHold,
        };
      }

      const victim = this.findStunnedNearby(2.3, false);
      if (victim) {
        if (s.role === 'doctor') {
          return {
            kind: 'heal',
            id: victim.state.id,
            label: `长按 E 救治 ${victim.state.name} · 按住 E 并移动可拖拽`,
            hold: true,
            progress: this.healTargetId === victim.state.id ? this.healHold / PLAYER.healTime : 0,
          };
        }
        return { kind: 'drag', id: victim.state.id, label: `长按 E 拖拽 ${victim.state.name}`, hold: true };
      }

      for (const table of this.room.tables) {
        if (table.destroyed || table.food <= 0) continue;
        if (dist2D(s.position.x, s.position.z, table.center.x, table.center.z) < 2.3) {
          return {
            kind: 'eat',
            id: table.index,
            label: `按 E 进食（体力 +${Math.round(PLAYER.foodStamina * ROLES[s.role].food)}）`,
            hold: false,
          };
        }
      }

      const lid = this.room.lids.find(
        (l) => l.open && dist2D(s.position.x, s.position.z, l.center.x, l.center.z) < 2.0
      );
      if (lid) {
        return { kind: 'drop', id: lid.index, label: '按 E 跳入水中', hold: false };
      }

      for (const winch of this.room.winches) {
        if (winch.active) continue;
        if (dist2D(s.position.x, s.position.z, winch.center.x, winch.center.z) < 2.2) {
          return {
            kind: 'winch',
            id: winch.index,
            label: '长按 E 转动绞盘',
            hold: true,
            progress: winch.progress,
          };
        }
      }
      return none;
    }
    return none;
  }

  private findStunnedNearby(range: number, inWater: boolean): Player | null {
    const s = this.local.state;
    let best: Player | null = null;
    let bestD = range;
    for (const p of this.players) {
      if (!p.alive || p === this.local) continue;
      if (p.state.mode !== 'stunned' || p.state.beingDragged) continue;
      const isWater = p.state.position.y < ROOM.waterY - 0.4;
      if (isWater !== inWater) continue;
      const d = Math.hypot(
        p.state.position.x - s.position.x,
        p.state.position.y - s.position.y,
        p.state.position.z - s.position.z
      );
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private switchHoldTime(): number {
    return 2 / ROLES[this.local.state.role].switch;
  }

  private handleInteract(dt: number): void {
    const target = this.currentInteract;
    const eDown = this.input.isDown('KeyE');
    const ePressed = this.input.wasPressed('KeyE');

    if (target.kind !== 'heal') {
      this.healHold = 0;
      this.healTargetId = -1;
    }

    if (target.kind === 'switch') {
      if (eDown) {
        if (this.switchLockIndex !== target.id) {
          this.switchLockIndex = target.id;
          this.switchHold = 0;
        }
        this.switchHold += dt;
        if (Math.floor(this.switchHold / 0.25) !== Math.floor((this.switchHold - dt) / 0.25)) {
          this.audio.switchRatchet();
        }
        if (this.switchHold >= this.switchHoldTime()) {
          const lid = this.room.lids[target.id];
          this.toggleLid(target.id, this.local);
          this.ui.toast(
            `${(target.id + 1).toString().padStart(2, '0')} 号洞盖${lid.open ? '开启' : '关闭'}`,
            'info'
          );
          this.switchHold = 0;
          this.switchLockIndex = -1;
        }
      } else {
        this.switchHold = 0;
        this.switchLockIndex = -1;
      }
      return;
    }

    if (target.kind === 'winch') {
      if (eDown) {
        const done = this.addWinch(target.id, dt, this.local);
        if (done) {
          this.credit(this.local, 'winch', SCORE.winchContribution);
          this.audio.lidSwitch();
        }
      }
      return;
    }

    if (target.kind === 'heal') {
      if (ePressed) {
        const move = this.movementInput();
        if (Math.hypot(move.x, move.z) > 0.1) {
          const victim = this.players.find((p) => p.state.id === target.id);
          if (victim) this.startLocalDrag(victim);
          return;
        }
      }
      if (eDown) {
        if (this.healTargetId !== target.id) {
          this.healTargetId = target.id;
          this.healHold = 0;
        }
        this.healHold += dt;
        if (this.healHold >= PLAYER.healTime) {
          const victim = this.players.find((p) => p.state.id === target.id);
          if (victim) this.healPlayer(this.local, victim);
          this.healHold = 0;
          this.healTargetId = -1;
        }
      } else {
        this.healHold = 0;
        this.healTargetId = -1;
      }
      return;
    }

    if (target.kind === 'drag') {
      if (eDown && ePressed) {
        const victim = this.players.find((p) => p.state.id === target.id);
        if (victim && victim.state.mode === 'stunned') this.startLocalDrag(victim);
      }
      return;
    }

    if (target.kind === 'eat') {
      if (ePressed) this.startLocalEat(target.id);
      return;
    }

    if (target.kind === 'climb') {
      if (ePressed) this.startLocalClimb(target.id);
      return;
    }

    if (target.kind === 'drop') {
      if (ePressed) this.startLocalDrop(target.id);
    }
  }

  private startLocalDrag(victim: Player): void {
    this.local.state.draggingId = victim.state.id;
    victim.state.beingDragged = true;
    this.dragDistance = 0;
    this.dragDir = { x: 0, z: 1 };
    this.ui.toast(`拖拽 ${victim.state.name} 中，松开 E 放下`, 'info');
  }

  private updateLocalDrag(dt: number): void {
    const s = this.local.state;
    const victim = this.players.find((p) => p.state.id === s.draggingId);
    if (!victim || !victim.alive || victim.state.mode !== 'stunned') {
      this.finishLocalDrag();
      return;
    }
    if (!this.input.isDown('KeyE')) {
      this.finishLocalDrag();
      return;
    }

    const input = this.movementInput();
    const forward = { x: -Math.sin(this.camYaw), z: -Math.cos(this.camYaw) };
    const right = { x: Math.cos(this.camYaw), z: -Math.sin(this.camYaw) };
    let dx = forward.x * input.z + right.x * input.x;
    let dz = forward.z * input.z + right.z * input.x;
    const len = Math.hypot(dx, dz);
    const inWater = victim.state.position.y < ROOM.waterY - 0.4;

    s.stamina = clamp(s.stamina - PLAYER.dragStamina * dt, 0, PLAYER.maxStamina);
    if (len > 0) {
      dx /= len;
      dz /= len;
      this.dragDir = { x: dx, z: dz };
      s.position.x += dx * PLAYER.dragSpeed * dt;
      s.position.z += dz * PLAYER.dragSpeed * dt;
      s.position.y = inWater ? -1.2 : 0;
      if (!inWater) this.room.resolveObstacles(s.position, PLAYER.bodyRadius);
      s.speed = PLAYER.dragSpeed;
      this.dragDistance += PLAYER.dragSpeed * dt;
    } else {
      s.speed = 0;
    }

    victim.state.position.x = s.position.x - this.dragDir.x * 0.9;
    victim.state.position.z = s.position.z - this.dragDir.z * 0.9;
    victim.state.position.y = inWater ? -1.2 : 0;

    if (s.stamina <= 0) this.finishLocalDrag();
  }

  private finishLocalDrag(): void {
    const s = this.local.state;
    const victim = this.players.find((p) => p.state.id === s.draggingId);
    if (victim) {
      victim.state.beingDragged = false;
      if (this.dragDistance > 1.0 && victim.alive) {
        this.credit(this.local, 'rescues', SCORE.dragRescue);
        victim.state.score.rescued += 1;
        this.audio.rescued();
        this.ui.toast(`${victim.state.name} 被你拖到了安全位置`, 'success');
      }
    }
    s.draggingId = null;
    this.dragDistance = 0;
  }

  private healPlayer(doctor: Player, victim: Player): void {
    if (!victim.alive || victim.state.mode !== 'stunned') return;
    const s = victim.state;
    for (const other of this.players) {
      if (other.state.draggingId === s.id) other.state.draggingId = null;
    }
    s.beingDragged = false;
    s.mode = s.position.y < ROOM.waterY - 0.4 ? 'water' : 'floor';
    s.stunTimer = 0;
    s.action = null;
    s.channelTarget = null;
    s.speed = 0;
    s.score.rescued += 1;
    this.credit(doctor, 'rescues', SCORE.heal);
    this.audio.rescued();
    this.ui.toast(`${doctor.state.name} 救治了 ${s.name}，${s.name} 恢复行动`, 'success');
  }

  // ------------------------------------------------------------------ 全局规则
  private updateStunTimers(dt: number): void {
    for (const p of this.players) {
      const s = p.state;
      if (!p.alive) continue;
      if (s.mode === 'stunned') {
        s.stunTimer -= dt;
        if (s.stunTimer <= 0) {
          s.stunTimer = 0;
          this.eliminatePlayer(p, 'stun');
          if (p !== this.local) {
            this.ui.toast(
              `${s.name} 被击晕超过 ${this.difficulty.stunTime} 秒未获救治，已淘汰`,
              'danger'
            );
          }
        }
      } else if (s.mode === 'knocked') {
        // 冲撞击倒：短暂僵直后自行起身，不会淘汰
        s.stunTimer -= dt;
        if (s.stunTimer <= 0) {
          s.stunTimer = 0;
          s.mode = s.position.y < ROOM.waterY - 0.4 ? 'water' : 'floor';
          s.speed = 0;
        }
      }
    }
  }

  private updateVitals(dt: number): void {
    for (const p of this.players) {
      const s = p.state;
      s.skillCooldown = Math.max(0, s.skillCooldown - dt);
      s.skillActiveTimer = Math.max(0, s.skillActiveTimer - dt);
      if (!p.alive) continue;
      const lid = this.room.nearestOpenLid(s.position.x, s.position.z, 2.35);
      const atSurface = s.mode === 'water' && s.position.y > ROOM.waterY - 1.0 && lid !== null;
      const moving = s.speed > 0.2;
      const sprinting = moving && p === this.local && (this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'));
      const boosting = moving && p === this.local && (this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'));
      const result = p.updateVitals(dt, atSurface, moving, sprinting, boosting);
      if (result.drowned) {
        this.eliminatePlayer(p, 'drown');
      }
    }
  }

  private eliminatePlayer(player: Player, reason: EliminationReason): void {
    if (!player.alive) return;
    // 释放拖拽关系，避免队友一直处于被拖状态
    for (const other of this.players) {
      if (other === player) continue;
      if (other.state.draggingId === player.state.id) {
        other.state.draggingId = null;
      }
      if (player.state.draggingId === other.state.id) {
        other.state.beingDragged = false;
      }
    }
    player.eliminate(reason);
    this.noDeathTime = 0;
    if (reason === 'stun') this.audio.bossLaugh();
    if (player === this.local) {
      const message =
        reason === 'drown'
          ? '氧气耗尽，你被淘汰'
          : `你被击晕超过 ${this.difficulty.stunTime} 秒未获救治，已淘汰`;
      this.ui.toast(message, 'danger');
      // 死亡瞬间从水下视角切出时，恢复一个正常俯视角度，避免仍卡在水下高度
      this.camPitch = Math.max(this.camPitch, 0.18);
      this.startSpectate();
    }
  }

  private extractPlayer(player: Player): void {
    if (!player.alive || !this.gateOpen) return;
    if (player.state.mode !== 'floor') return;
    if (!this.inExtractionZone(player.state.position.x, player.state.position.z)) return;
    this.extractionOrder += 1;
    player.state.score.extractOrder = this.extractionOrder;
    player.extract();
    this.audio.extractSuccess();
    this.ui.toast(`${player.state.name} 撤离成功（第 ${this.extractionOrder} 位）`, 'success');
    if (player === this.local) {
      // 本地撤离后进入观战，并给其他玩家一个短暂的撤离窗口，便于结算排名
      if (this.extractionWindow < 0) this.extractionWindow = 8;
      this.startSpectate();
    }
  }

  private updateExtraction(dt: number): void {
    const s = this.local.state;
    if (!this.gateOpen || !this.local.alive || s.mode !== 'floor') {
      this.extractHold = 0;
      return;
    }
    if (this.inExtractionZone(s.position.x, s.position.z)) {
      this.extractHold += dt;
      if (this.extractHold >= ROUND.extractHold) {
        this.extractHold = 0;
        this.extractPlayer(this.local);
      }
    } else {
      this.extractHold = 0;
    }
  }

  private inExtractionZone(x: number, z: number): boolean {
    return dist2D(x, z, this.room.extractCenter.x, this.room.extractCenter.z) < ROOM.extractRadius;
  }

  private toggleLid(index: number, actor: Player): void {
    const lid = this.room.lids[index];
    lid.open = !lid.open;
    lid.switching = 0.8;
    this.audio.lidSwitch();
    this.boss.hear(lid.center.x, lid.center.z, 1.4);
    if (lid.open) {
      // 开盖共享分：附近有其他存活玩家时奖励
      const nearby = this.players.some(
        (p) =>
          p !== actor &&
          p.alive &&
          dist2D(p.state.position.x, p.state.position.z, lid.center.x, lid.center.z) < 5
      );
      if (nearby) this.credit(actor, 'lidShares', SCORE.lidShare);
    }
  }

  private addWinch(index: number, amount: number, actor?: Player): boolean {
    const winch = this.room.winches[index];
    if (!winch || winch.active) return false;
    const roleMult = actor ? ROLES[actor.state.role].winch : 1;
    winch.progress = clamp(winch.progress + (amount * roleMult) / ROUND.winchHold, 0, 1);
    this.boss.hear(winch.center.x, winch.center.z, 0.6);
    if (winch.progress >= 1) {
      winch.active = true;
      winch.progress = 1;
      this.audio.phaseChange();
      this.ui.toast('一台绞盘启动', 'success');
      if (this.room.winches.every((w) => w.active)) {
        this.openGate(true);
      }
      return true;
    }
    return false;
  }

  private credit(player: Player, key: 'rescues' | 'lidShares' | 'winch' | 'blocks', amount: number): void {
    switch (key) {
      case 'rescues':
        player.state.score.rescues += amount;
        break;
      case 'lidShares':
        player.state.score.lidShares += amount;
        break;
      case 'winch':
        player.state.score.winch += amount;
        break;
      case 'blocks':
        player.state.score.blocks += amount;
        break;
    }
  }

  // ------------------------------------------------------------------ 观战 / 相机
  private startSpectate(): void {
    const alive = this.players.filter((p) => p.alive);
    this.spectateId = alive.length > 0 ? alive[0].state.id : -1;
    if (this.spectateId >= 0) {
      const target = this.players.find((p) => p.state.id === this.spectateId)!;
      this.ui.setSpectate(target.state.name);
      if (target.state.position.y > ROOM.waterY + 0.1) this.camPitch = Math.max(this.camPitch, 0.18);
    } else {
      this.ui.setSpectate('鼠王');
    }
    // 首次进入观战时直接对准目标高度，避免相机仍停在水下
    this.spectateSnap = true;
  }

  private switchSpectate(dir: number): void {
    const alive = this.players.filter((p) => p.alive);
    if (alive.length <= 1) return;
    const idx = alive.findIndex((p) => p.state.id === this.spectateId);
    const next = alive[(idx + dir + alive.length) % alive.length];
    if (!next || next.state.id === this.spectateId) return;
    this.spectateId = next.state.id;
    this.ui.setSpectate(next.state.name);
    // 目标在地板上时抬高到正常俯视角，避免沿用上一目标的低角度/水下视角
    if (next.state.position.y > ROOM.waterY + 0.1) this.camPitch = Math.max(this.camPitch, 0.18);
    // 切换目标后让相机立即跳到新目标，避免看起来没有反应
    this.spectateSnap = true;
  }

  private spectateDirection(): number {
    const left = this.input.wasPressed('ArrowLeft') || this.input.wasPressed('KeyA');
    const right = this.input.wasPressed('ArrowRight') || this.input.wasPressed('KeyD');
    if (left === right) return 0;
    return right ? 1 : -1;
  }

  private updateCamera(dt: number): void {
    let target: { x: number; y: number; z: number };
    let distance = this.camDist;
    let spectatingFloor = false;

    if (this.local.alive) {
      target = { x: this.local.state.position.x, y: this.local.state.position.y + 1.15, z: this.local.state.position.z };
      if (this.ui) this.ui.setSpectate(null);
    } else {
      if (this.spectateId < 0 || !this.players.find((p) => p.state.id === this.spectateId && p.alive)) {
        this.startSpectate();
      }
      const dir = this.spectateDirection();
      if (dir !== 0) this.switchSpectate(dir);
      const sp = this.players.find((p) => p.state.id === this.spectateId && p.alive);
      if (sp) {
        target = { x: sp.state.position.x, y: sp.state.position.y + 1.05, z: sp.state.position.z };
        distance = 6.2;
        spectatingFloor = sp.state.position.y > ROOM.waterY + 0.1;
      } else {
        target = { x: this.boss.position.x, y: 3.0, z: this.boss.position.z };
        distance = 9;
      }
    }

    if (!this.local.alive) {
      this.camYaw += dt * 0.18;
    }

    const back = new THREE.Vector3(
      Math.sin(this.camYaw) * Math.cos(this.camPitch),
      Math.sin(this.camPitch),
      Math.cos(this.camYaw) * Math.cos(this.camPitch)
    );
    const camTarget = new THREE.Vector3(target.x, target.y, target.z);
    const desired = camTarget.clone().addScaledVector(back, distance);

    // 限制在房间内
    const r = Math.hypot(desired.x, desired.z);
    const maxR = ROOM.radius - 0.7;
    if (r > maxR) {
      desired.x = (desired.x / r) * maxR;
      desired.z = (desired.z / r) * maxR;
    }
    desired.y = clamp(desired.y, ROOM.bottomY + 0.7, ROOM.ceilingY - 0.4);
    // 观战地板上的玩家时，即使镜头俯角很低也不能沉到水面以下
    if (spectatingFloor) desired.y = Math.max(desired.y, ROOM.waterY + 1.6);

    if (this.spectateSnap) {
      this.camera.position.copy(desired);
      this.spectateSnap = false;
    } else {
      this.camera.position.lerp(desired, 1 - Math.exp(-10 * dt));
    }

    if (this.shake > 0.001) {
      this.shake = Math.max(0, this.shake - dt * 1.6);
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.42;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.32;
      this.camera.position.z += (Math.random() - 0.5) * this.shake * 0.42;
    }

    this.camera.lookAt(camTarget);

    const underwater = this.camera.position.y < ROOM.waterY + 0.1;
    if (underwater !== this.lastUnderwater) {
      this.lastUnderwater = underwater;
      this.audio.setUnderwater(underwater);
    }
    this.ui.setUnderwater(underwater);
  }

  // ------------------------------------------------------------------ HUD / 结算
  private updateHud(dt: number): void {
    const s = this.local.state;
    this.ui.updateVitals(s.oxygen, s.stamina);
    const skill = SKILLS[s.role];
    this.ui.updateSkill(skill.name, s.skillCooldown, s.skillActiveTimer > 0, skill.desc);
    const ratio = clamp(this.elapsed / this.roundDuration, 0, 1);
    const timerText = this.timeLeft > 0 ? formatTime(this.timeLeft) : formatTime(Math.max(0, this.extractionWindow));
    this.ui.updateTimer(timerText, PHASE_NAMES[this.phase], ratio);
    this.ui.updateTeam(this.players, 0);

    const dangerStates = ['甩钩蓄力', '举锤', '甩钩', '野蛮冲撞蓄力', '野蛮冲撞'];
    const bossLabel = `${this.boss.enraged ? '暴怒 · ' : ''}${this.boss.currentStateLabel}`;
    this.ui.updateBossState(bossLabel, dangerStates.includes(this.boss.currentStateLabel));

    if (!this.local.alive) {
      this.ui.setPrompt(null);
    } else if (s.mode === 'hooked') {
      this.ui.setPrompt('你被鱼钩勾住，正被拖向鼠王！', null);
    } else if (s.mode === 'knocked') {
      this.ui.setPrompt(`你被鼠王撞倒，${Math.max(1, Math.ceil(s.stunTimer))} 秒后恢复`);
    } else if (s.mode === 'stunned') {
      this.ui.setPrompt(`你被击晕了，${Math.ceil(s.stunTimer)} 秒内未被医生救治将死亡`);
    } else if (s.action === 'eat') {
      this.ui.setPrompt('进食中…', s.actionTimer / s.actionTotal);
    } else if (s.draggingId !== null) {
      this.ui.setPrompt('拖拽中 · 松开 E 放下', null);
    } else {
      const target = this.currentInteract;
      if (target.kind) {
        this.ui.setPrompt(target.label, target.hold ? target.progress ?? 0 : null);
      } else if (this.local.state.oxygen < 30) {
        this.ui.setPrompt('氧气不足！立刻寻找开盖洞口换气！', null);
      } else {
        this.ui.setPrompt(null);
      }
    }

    this.ui.setExtraction(this.extractionWindow >= 0 ? this.extractionWindow : null);
    this.audio.updateHeartbeat(dt, s.oxygen / 100, this.local.alive);
  }

  private computeTotal(p: Player): number {
    const sc = p.state.score;
    let total =
      sc.rescues +
      sc.blocks +
      sc.lidShares +
      sc.winch +
      sc.rescued * SCORE.rescuedSelf +
      Math.floor(p.state.survivalTime / 10) * SCORE.survivalPer10s;
    if (sc.extracted) {
      total += 100 + (SCORE.extractOrder[sc.extractOrder - 1] ?? 0);
    }
    return total;
  }

  private endRound(): void {
    if (this.ended) return;
    this.ended = true;
    this.roundActive = false;
    this.audio.hookReelStop();
    this.ui.setExtraction(null);
    this.ui.setSpectate(null);
    this.ui.setPrompt(null);
    this.ui.setPaused(false);
    this.input.releaseLock();
    this.audio.stopAmbience();

    const rows: RankRow[] = this.players
      .map((p) => {
        const st = p.state;
        let status = '存活未撤离';
        if (st.mode === 'extracted') status = '撤离成功';
        else if (st.mode === 'eliminated') {
          status = st.elimination === 'drown' ? '溺水淘汰' : '击晕死亡';
        } else if (this.gateOpen) status = '未撤离';
        return {
          name: st.name,
          color: `#${st.color.toString(16).padStart(6, '0')}`,
          status,
          total: this.computeTotal(p),
          extracted: st.mode === 'extracted',
          order: st.score.extractOrder,
          survival: st.survivalTime,
          rescues: st.score.rescues,
          blocks: st.score.blocks,
          lidShares: st.score.lidShares,
          winch: st.score.winch,
          isLocal: p === this.local,
        };
      })
      .sort((a, b) => {
        if (a.extracted !== b.extracted) return a.extracted ? -1 : 1;
        if (a.extracted && b.extracted) return a.order - b.order;
        return b.total - a.total;
      });

    const extractedCount = rows.filter((r) => r.extracted).length;
    const localWin = this.local.state.mode === 'extracted';
    let title = '撤离失败';
    if (localWin) title = '撤离成功';
    else if (extractedCount === 0) title = '鼠王胜利';
    const subtitle =
      extractedCount === 0
        ? '没有玩家活着撤离，鼠王统治了地牢'
        : `${extractedCount} 名玩家成功撤离 · ${localWin ? '你赢得了个人胜利' : '你未能进入撤离区'}`;

    this.ui.showEnd(title, subtitle, rows);
  }
}

function actionLerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
