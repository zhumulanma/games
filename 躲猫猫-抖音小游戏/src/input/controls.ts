import * as THREE from 'three';
import { clamp } from '../config';
import { viewport } from '../platform/runtime';
import type { TouchHandler, TouchPoint } from '../platform/touch';

const JOY_RADIUS = 52;
const LOOK_SENS = 0.0045;
const PITCH_SENS = 0.0035;
/** 默认镜头朝向：从房间南侧较高的位置看向北侧 */
const DEFAULT_YAW = Math.PI;
const DEFAULT_PITCH = 0.9;
/** 移动时松开视角多久后自动回正 */
const RECENTER_DELAY = 2.2;

export interface JoystickState {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
}

/**
 * 小游戏触摸控制：左半屏虚拟摇杆移动，右半屏拖动转视角。
 * 移动中一段时间不碰右侧时镜头自动回正；也可通过 HUD 的「回正」按钮立即复位。
 */
export class Controls implements TouchHandler {
  moveX = 0;
  moveY = 0;
  yaw = DEFAULT_YAW;
  pitch = DEFAULT_PITCH;

  private joyId: number | null = null;
  private lookId: number | null = null;
  private readonly joyOrigin = new THREE.Vector2();
  private readonly lastLook = new THREE.Vector2();
  private knobX = 0;
  private knobY = 0;
  private lookIdle = 0;

  handleTouchStart(t: TouchPoint): boolean {
    if (this.joyId === null && t.x < viewport.width * 0.5) {
      this.joyId = t.id;
      this.joyOrigin.set(t.x, t.y);
      this.knobX = 0;
      this.knobY = 0;
      this.moveX = 0;
      this.moveY = 0;
      return true;
    }
    if (this.lookId === null) {
      this.lookId = t.id;
      this.lastLook.set(t.x, t.y);
      this.lookIdle = 0;
      return true;
    }
    return false;
  }

  handleTouchMove(t: TouchPoint) {
    if (t.id === this.joyId) {
      let dx = t.x - this.joyOrigin.x;
      let dy = t.y - this.joyOrigin.y;
      const len = Math.hypot(dx, dy);
      if (len > JOY_RADIUS) {
        dx = (dx / len) * JOY_RADIUS;
        dy = (dy / len) * JOY_RADIUS;
      }
      this.knobX = dx;
      this.knobY = dy;

      let nx = dx / JOY_RADIUS;
      let ny = -dy / JOY_RADIUS;
      const m = Math.hypot(nx, ny);
      if (m < 0.14) {
        nx = 0;
        ny = 0;
      } else if (m > 1) {
        nx /= m;
        ny /= m;
      }
      this.moveX = nx;
      this.moveY = ny;
    } else if (t.id === this.lookId) {
      const dx = t.x - this.lastLook.x;
      const dy = t.y - this.lastLook.y;
      this.lastLook.set(t.x, t.y);
      this.yaw -= dx * LOOK_SENS;
      this.pitch = clamp(this.pitch - dy * PITCH_SENS, 0.25, 1.15);
      this.lookIdle = 0;
    }
  }

  handleTouchEnd(t: TouchPoint) {
    if (t.id === this.joyId) {
      this.joyId = null;
      this.moveX = 0;
      this.moveY = 0;
      this.knobX = 0;
      this.knobY = 0;
    }
    if (t.id === this.lookId) {
      this.lookId = null;
      this.lookIdle = 0;
    }
  }

  /**
   * 移动中且一段时间没有拖动视角时，缓慢回到默认俯视角度。
   * 手动拖动期间不会自动回正。
   */
  update(dt: number, autoRecenter = false) {
    if (this.lookId !== null || !autoRecenter) {
      this.lookIdle = 0;
      return;
    }
    this.lookIdle += dt;
    if (this.lookIdle < RECENTER_DELAY) return;
    const k = 1 - Math.exp(-dt * 2.4);
    let diff = DEFAULT_YAW - this.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.yaw += diff * k;
    this.pitch += (DEFAULT_PITCH - this.pitch) * k;
  }

  /** 立即把镜头转回默认俯视角度 */
  resetView() {
    this.yaw = DEFAULT_YAW;
    this.pitch = DEFAULT_PITCH;
    this.lookIdle = 0;
  }

  isMoving(): boolean {
    return this.joyId !== null && (this.moveX !== 0 || this.moveY !== 0);
  }

  reset() {
    this.joyId = null;
    this.lookId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.knobX = 0;
    this.knobY = 0;
    this.lookIdle = 0;
    this.yaw = DEFAULT_YAW;
    this.pitch = DEFAULT_PITCH;
  }

  getJoystickState(): JoystickState {
    if (this.joyId === null) {
      return { active: false, originX: 0, originY: 0, knobX: 0, knobY: 0 };
    }
    return {
      active: true,
      originX: this.joyOrigin.x,
      originY: this.joyOrigin.y,
      knobX: this.knobX,
      knobY: this.knobY,
    };
  }

  /** 世界空间期望移动方向 */
  wishDirection(out: THREE.Vector3): THREE.Vector3 {
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    // 相机位于 (sinYaw, cosYaw) 方向，视线朝其反方向
    out.set(-sy * this.moveY + cy * this.moveX, 0, -cy * this.moveY - sy * this.moveX);
    if (out.lengthSq() > 1) out.normalize();
    return out;
  }
}
