import * as THREE from 'three';
import { clamp } from '../config';

const JOY_RADIUS = 52;
const LOOK_SENS = 0.0045;
const PITCH_SENS = 0.0035;
/** 默认镜头朝向：从房间南侧较高的位置看向北侧 */
const DEFAULT_YAW = Math.PI;
const DEFAULT_PITCH = 0.9;
/** 移动时松开视角多久后自动回正 */
const RECENTER_DELAY = 2.2;

/**
 * 左手摇杆移动 + 右手拖动转视角（移动端），
 * 桌面端补了 WASD 移动与鼠标拖动视角。
 */
export class Controls {
  moveX = 0;
  moveY = 0;
  yaw = DEFAULT_YAW;
  pitch = DEFAULT_PITCH;

  onDebugKey?: (key: string) => void;

  private joyPointer: number | null = null;
  private lookPointer: number | null = null;
  private readonly joyOrigin = new THREE.Vector2();
  private readonly lastLook = new THREE.Vector2();
  private readonly keys = new Set<string>();
  private lookIdle = 0;

  constructor(
    private readonly el: HTMLElement,
    private readonly joyBase: HTMLElement,
    private readonly joyKnob: HTMLElement,
  ) {
    el.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose() {
    this.el.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.joyBase.classList.remove('on');
    this.joyKnob.style.transform = 'translate(0px, 0px)';
  }

  private onContextMenu = (e: Event) => e.preventDefault();
  private onBlur = () => this.keys.clear();

  private onPointerDown = (e: PointerEvent) => {
    this.lookIdle = 0;
    if (e.pointerType === 'mouse') {
      this.lookPointer = e.pointerId;
      this.lastLook.set(e.clientX, e.clientY);
      return;
    }
    if (this.joyPointer === null && e.clientX < window.innerWidth * 0.5) {
      this.joyPointer = e.pointerId;
      this.joyOrigin.set(e.clientX, e.clientY);
      this.joyBase.style.left = `${e.clientX}px`;
      this.joyBase.style.top = `${e.clientY}px`;
      this.joyBase.classList.add('on');
      this.joyKnob.style.transform = 'translate(0px, 0px)';
    } else if (this.lookPointer === null) {
      this.lookPointer = e.pointerId;
      this.lastLook.set(e.clientX, e.clientY);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerId === this.joyPointer) {
      let dx = e.clientX - this.joyOrigin.x;
      let dy = e.clientY - this.joyOrigin.y;
      const len = Math.hypot(dx, dy);
      if (len > JOY_RADIUS) {
        dx = (dx / len) * JOY_RADIUS;
        dy = (dy / len) * JOY_RADIUS;
      }
      this.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;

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
    } else if (e.pointerId === this.lookPointer) {
      const dx = e.clientX - this.lastLook.x;
      const dy = e.clientY - this.lastLook.y;
      this.lastLook.set(e.clientX, e.clientY);
      this.yaw -= dx * LOOK_SENS;
      this.pitch = clamp(this.pitch - dy * PITCH_SENS, 0.06, 1.05);
      this.lookIdle = 0;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId === this.joyPointer) {
      this.joyPointer = null;
      this.moveX = 0;
      this.moveY = 0;
      this.joyBase.classList.remove('on');
      this.joyKnob.style.transform = 'translate(0px, 0px)';
    }
    if (e.pointerId === this.lookPointer) this.lookPointer = null;
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      this.keys.add(k);
      e.preventDefault();
    }
    if (k === '[' || k === ']' || k === 'r') this.onDebugKey?.(k);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  /** 键盘输入并入摇杆输出；同时处理 Q/E 转视角 */
  update(dt: number) {
    if (this.joyPointer === null) {
      let kx = 0;
      let ky = 0;
      if (this.keys.has('w') || this.keys.has('arrowup')) ky += 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) ky -= 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) kx -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) kx += 1;
      const len = Math.hypot(kx, ky);
      if (len > 0) {
        kx /= len;
        ky /= len;
      }
      this.moveX = kx;
      this.moveY = ky;
    }
    if (this.keys.has('q')) {
      this.yaw += 2.2 * dt;
      this.lookIdle = 0;
    }
    if (this.keys.has('e')) {
      this.yaw -= 2.2 * dt;
      this.lookIdle = 0;
    }

    // 移动中且一段时间没有拖动视角时，缓慢回到默认俯视角度
    if (this.lookPointer !== null || Math.hypot(this.moveX, this.moveY) < 0.05) {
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
    return Math.hypot(this.moveX, this.moveY) >= 0.14;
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
