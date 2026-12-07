import * as THREE from 'three';
import { PLAYER, ROOM, ROLES } from '../config';
import type { RoleId } from '../config';
import type { EliminationReason, PlayerMode, PlayerState } from '../types';
import { clamp, damp } from '../utils';
import { createPlayerModel, type PlayerModel } from '../scene/actors';

export function createEmptyScore(): PlayerState['score'] {
  return {
    survivalTime: 0,
    rescues: 0,
    blocks: 0,
    lidShares: 0,
    winch: 0,
    rescued: 0,
    extracted: false,
    extractOrder: 0,
    total: 0,
  };
}

/** 体力低于 1/3 后，移速随剩余体力线性下降 */
export function staminaSpeedFactor(stamina: number): number {
  const ratio = clamp(stamina / PLAYER.maxStamina, 0, 1);
  const threshold = 1 / 3;
  if (ratio >= threshold) return 1;
  return PLAYER.exhaustedSpeed + (1 - PLAYER.exhaustedSpeed) * (ratio / threshold);
}

export class Player {
  readonly state: PlayerState;
  readonly model: PlayerModel;
  private animTime = 0;
  private flashTimer = 0;
  private baseColor: THREE.Color;

  constructor(
    id: number,
    name: string,
    color: number,
    isBot: boolean,
    spawn: { x: number; y: number; z: number },
    role: RoleId
  ) {
    this.state = {
      id,
      name,
      isBot,
      role,
      color,
      position: { ...spawn },
      yaw: 0,
      mode: 'water',
      oxygen: PLAYER.maxOxygen,
      stamina: PLAYER.maxStamina,
      stunTimer: 0,
      actionTimer: 0,
      actionTotal: 0,
      action: null,
      channelTarget: null,
      beingDragged: false,
      draggingId: null,
      elimination: null,
      survivalTime: 0,
      score: createEmptyScore(),
      atSurface: false,
      speed: 0,
      skillCooldown: 0,
      skillActiveTimer: 0,
    };
    this.model = createPlayerModel(color, name, role);
    this.model.group.position.set(spawn.x, spawn.y, spawn.z);
    this.baseColor = new THREE.Color(color);
  }

  get alive(): boolean {
    return this.state.mode !== 'eliminated' && this.state.mode !== 'extracted';
  }

  get visible(): boolean {
    return this.alive;
  }

  /** 难度对氧气/体力消耗的倍率 */
  private drainMultiplier = 1;

  setDrainMultiplier(mult: number): void {
    this.drainMultiplier = mult;
  }

  setMode(mode: PlayerMode): void {
    this.state.mode = mode;
    if (mode !== 'stunned' && mode !== 'knocked') this.state.stunTimer = 0;
  }

  /** 每帧生存数值结算；返回是否因缺氧死亡 */
  updateVitals(
    dt: number,
    atSurface: boolean,
    moving: boolean,
    sprinting: boolean,
    swimmingBoost: boolean
  ): { drowned: boolean } {
    const s = this.state;
    if (!this.alive) {
      s.survivalTime += s.mode === 'extracted' ? dt : 0;
      return { drowned: false };
    }
    s.survivalTime += dt;
    s.atSurface = atSurface;
    const skillActive = s.skillActiveTimer > 0;

    if (s.mode === 'water' || s.mode === 'climb') {
      const oxygenMult = ROLES[s.role].oxygen;
      s.oxygen +=
        (atSurface
          ? PLAYER.oxygenSurfaceGain
          : -PLAYER.oxygenDrain * oxygenMult * this.drainMultiplier * (skillActive ? 2.2 : 1)) *
        (s.mode === 'climb' ? 0.4 : 1) *
        dt;
      s.stamina +=
        (moving
          ? -(swimmingBoost ? PLAYER.staminaSwim * 1.7 : PLAYER.staminaSwim) *
            this.drainMultiplier *
            (skillActive ? 2 : 1)
          : -PLAYER.staminaFloat * this.drainMultiplier) * dt;
    } else if (s.mode === 'floor' || s.mode === 'drop') {
      s.oxygen += PLAYER.oxygenFloorGain * dt;
      if (moving) {
        s.stamina +=
          -(sprinting ? PLAYER.staminaRun : PLAYER.staminaRun * 0.35) *
          this.drainMultiplier *
          (skillActive ? 2 : 1) *
          dt;
      } else {
        s.stamina += PLAYER.staminaFloorRegen * dt;
      }
    } else if (s.mode === 'stunned' || s.mode === 'knocked') {
      const underwater = s.position.y < ROOM.waterY - 0.5;
      const oxygenMult = ROLES[s.role].oxygen;
      s.oxygen +=
        (underwater
          ? -PLAYER.oxygenDrain * 0.75 * oxygenMult * this.drainMultiplier
          : PLAYER.oxygenFloorGain * 0.5) * dt;
      s.stamina += PLAYER.staminaFloorRegen * 0.4 * dt;
    } else if (s.mode === 'hooked') {
      // 被鱼钩拖拽期间暂停生存数值结算
    }

    s.oxygen = clamp(s.oxygen, 0, PLAYER.maxOxygen);
    s.stamina = clamp(s.stamina, 0, PLAYER.maxStamina);

    if (s.oxygen <= 0) {
      return { drowned: true };
    }
    return { drowned: false };
  }

  applyStun(duration: number): void {
    if (!this.alive) return;
    this.state.mode = 'stunned';
    this.state.stunTimer = duration;
    this.state.action = null;
    this.state.channelTarget = null;
    this.flashTimer = 0.4;
  }

  /** 被野蛮冲撞撞倒：短暂倒地，僵直结束后自动恢复 */
  applyKnockdown(duration: number): void {
    if (!this.alive) return;
    this.state.mode = 'knocked';
    this.state.stunTimer = duration;
    this.state.action = null;
    this.state.channelTarget = null;
    this.state.beingDragged = false;
    this.state.atSurface = false;
    this.state.speed = 0;
    this.flashTimer = 0.3;
  }

  /** 被鱼钩勾住：暂停自主行动，由鼠王拖拽到身边 */
  applyHooked(): void {
    if (!this.alive) return;
    this.state.mode = 'hooked';
    this.state.stunTimer = 0;
    this.state.action = null;
    this.state.channelTarget = null;
    this.state.draggingId = null;
    this.state.beingDragged = false;
    this.state.atSurface = false;
    this.state.speed = 0;
    this.flashTimer = 0.35;
  }

  eliminate(reason: EliminationReason): void {
    if (!this.alive) return;
    this.state.mode = 'eliminated';
    this.state.elimination = reason;
    this.state.stunTimer = 0;
    this.state.action = null;
    this.state.draggingId = null;
    this.state.beingDragged = false;
    this.model.group.visible = false;
  }

  extract(): void {
    if (!this.alive) return;
    this.state.mode = 'extracted';
    this.state.score.extracted = true;
    this.model.group.visible = false;
  }

  flash(): void {
    this.flashTimer = 0.35;
  }

  /** 视觉同步：位置、朝向、肢体动画 */
  updateVisual(dt: number, cameraYaw: number): void {
    const s = this.state;
    const m = this.model;
    if (!this.alive) {
      m.group.visible = false;
      return;
    }
    m.group.visible = true;
    this.animTime += dt;

    m.group.position.set(s.position.x, s.position.y, s.position.z);
    // 水下移动朝向优先跟随速度方向，地板跟随 yaw
    const targetYaw = s.mode === 'water' ? s.yaw : s.yaw;
    m.group.rotation.y = damp(m.group.rotation.y, targetYaw, 14, dt);

    const moveSpeed = s.speed;
    const swim = s.mode === 'water' || s.mode === 'climb';
    const moving = moveSpeed > 0.15;

    if (s.mode === 'hooked') {
      // 被钩住：身体后仰、双臂挣扎，提示正被拖向鼠王
      m.body.rotation.x = damp(m.body.rotation.x, -0.35, 10, dt);
      m.body.rotation.z = Math.sin(this.animTime * 13) * 0.18;
      m.body.position.y = damp(m.body.position.y, 0.08, 8, dt);
      m.leftArm.rotation.x = -2.2 + Math.sin(this.animTime * 12) * 0.35;
      m.rightArm.rotation.x = -2.2 - Math.sin(this.animTime * 12) * 0.35;
      m.leftLeg.rotation.x = Math.sin(this.animTime * 9) * 0.4;
      m.rightLeg.rotation.x = -Math.sin(this.animTime * 9) * 0.4;
      m.ringMat.color.setHex(0xff4a2a);
      m.ringMat.opacity = 0.9;
    } else if (s.mode === 'stunned' || s.mode === 'knocked') {
      m.body.rotation.x = damp(m.body.rotation.x, -1.35, 10, dt);
      m.body.rotation.z = damp(m.body.rotation.z, 0.5, 10, dt);
      m.body.position.y = damp(m.body.position.y, 0.25, 8, dt);
      m.ringMat.color.setHex(0xffb03c);
      m.ringMat.opacity = 0.85;
    } else if (swim) {
      m.body.rotation.z = damp(m.body.rotation.z, 0, 8, dt);
      // 靠近水面时直立露头，深水时保持水平游泳姿态，避免身体穿过金属地板
      const nearSurface = s.position.y > -1.25;
      const targetTilt = nearSurface ? 0.1 : moving ? 0.95 : 0.88;
      m.body.rotation.x = damp(m.body.rotation.x, targetTilt, 7, dt);
      m.body.position.y = Math.sin(this.animTime * 2.2) * 0.05;

      const stroke = Math.sin(this.animTime * (moving ? 9 : 2.4));
      m.leftArm.rotation.x = -1.0 - stroke * 0.75;
      m.rightArm.rotation.x = -1.0 + stroke * 0.75;
      m.leftArm.rotation.z = -0.18;
      m.rightArm.rotation.z = 0.18;
      m.leftLeg.rotation.x = 0.35 + stroke * 0.5;
      m.rightLeg.rotation.x = 0.35 - stroke * 0.5;
      m.ringMat.color.copy(this.baseColor);
      m.ringMat.opacity = 0.4;
    } else {
      m.body.rotation.z = damp(m.body.rotation.z, 0, 8, dt);
      m.body.rotation.x = damp(m.body.rotation.x, 0, 8, dt);
      m.body.position.y = Math.abs(Math.sin(this.animTime * (moving ? 9 : 1.8))) * (moving ? 0.06 : 0.01);

      const swing = Math.sin(this.animTime * (moving ? 10 : 2)) * (moving ? 0.8 : 0.05);
      m.leftArm.rotation.x = moveSpeed > 0.1 ? swing : -0.08;
      m.rightArm.rotation.x = moveSpeed > 0.1 ? -swing : -0.08;
      m.leftArm.rotation.z = -0.08;
      m.rightArm.rotation.z = 0.08;
      m.leftLeg.rotation.x = moveSpeed > 0.1 ? -swing * 0.8 : 0;
      m.rightLeg.rotation.x = moveSpeed > 0.1 ? swing * 0.8 : 0;
      m.ringMat.color.copy(this.baseColor);
      m.ringMat.opacity = 0.55;
    }

    // 低氧警示闪烁
    if (s.oxygen < 20) {
      const t = (Math.sin(this.animTime * 8) + 1) * 0.5;
      m.ringMat.color.setRGB(1, 0.25 + t * 0.2, 0.15);
      m.ringMat.opacity = 0.6 + t * 0.35;
    }

    // 受击闪光
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      const mat = m.body.children[0] as THREE.Mesh;
      if (mat && mat.material instanceof THREE.MeshStandardMaterial) {
        mat.material.emissive.setHex(0x662211);
      }
    } else {
      const mat = m.body.children[0] as THREE.Mesh;
      if (mat && mat.material instanceof THREE.MeshStandardMaterial) {
        mat.material.emissive.setHex(0x000000);
      }
    }

    // 状态环高度：水下跟随脚部；地板贴地
    m.ring.position.y = 0.04;
    if (s.mode === 'water' && s.position.y < ROOM.waterY - 0.4) {
      m.ring.visible = false;
    } else {
      m.ring.visible = true;
    }

    // 名字标签：深水时贴近头顶，避免浮到地板之上穿帮
    const deepUnderwater = s.position.y < -1.35;
    m.label.position.y = deepUnderwater ? 1.0 : 1.95;
    void cameraYaw;
  }
}
