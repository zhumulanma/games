import * as THREE from 'three';

export type CameraPreset = 'home' | 'exterior';

interface PointerPos {
  x: number;
  y: number;
}

export class OrbitCamera {
  readonly camera: THREE.PerspectiveCamera;
  private dom: HTMLElement;
  autoRotate = true;
  enabled = true;

  private theta = 0.92;
  private phi = 1.16;
  private dist = 86;
  private tTheta = 0.92;
  private tPhi = 1.16;
  private tDist = 86;

  private target = new THREE.Vector3(-8.0, -0.5, 10.5);
  private tTarget = new THREE.Vector3(-8.0, -0.5, 10.5);
  private preset: CameraPreset = 'home';

  private minDist = 24;
  private maxDist = 150;

  private pointers = new Map<number, PointerPos>();
  private lastX = 0;
  private lastY = 0;
  private pinchPrev = 0;
  private lastInteract = 0;
  private dragging = false;

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    this.camera = camera;
    this.dom = dom;

    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('pointercancel', this.onUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContext);
  }

  private onContext = (ev: Event): void => {
    ev.preventDefault();
  };

  private pinchDistance(): number {
    const list = Array.from(this.pointers.values());
    if (list.length < 2) return 0;
    return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
  }

  private onDown = (ev: Event): void => {
    if (!this.enabled) return;
    const e = ev as PointerEvent;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.dom.setPointerCapture(e.pointerId);
    } catch (err) {
      // 忽略不支持指针捕获的环境
    }
    if (this.pointers.size === 1) {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    } else if (this.pointers.size === 2) {
      this.pinchPrev = this.pinchDistance();
    }
    this.lastInteract = performance.now();
  };

  private onMove = (ev: Event): void => {
    const e = ev as PointerEvent;
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.pointers.size === 1 && this.dragging) {
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.tTheta -= dx * 0.0055;
      this.tPhi = Math.max(0.32, Math.min(1.62, this.tPhi - dy * 0.0055));
      this.lastInteract = performance.now();
    } else if (this.pointers.size === 2) {
      const d = this.pinchDistance();
      if (this.pinchPrev > 0 && d > 0) {
        this.tDist = Math.max(this.minDist, Math.min(this.maxDist, this.tDist * (this.pinchPrev / d)));
      }
      this.pinchPrev = d;
      this.lastInteract = performance.now();
    }
  };

  private onUp = (ev: Event): void => {
    const e = ev as PointerEvent;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 1) {
      const rest = Array.from(this.pointers.values())[0];
      this.lastX = rest.x;
      this.lastY = rest.y;
      this.dragging = true;
      this.pinchPrev = 0;
    } else if (this.pointers.size === 0) {
      this.dragging = false;
      this.pinchPrev = 0;
    } else {
      this.pinchPrev = this.pinchDistance();
    }
  };

  private onWheel = (ev: Event): void => {
    if (!this.enabled) return;
    ev.preventDefault();
    const e = ev as WheelEvent;
    const factor = Math.exp(e.deltaY * 0.0012);
    this.tDist = Math.max(this.minDist, Math.min(this.maxDist, this.tDist * factor));
    this.lastInteract = performance.now();
  };

  setPreset(preset: CameraPreset): void {
    this.preset = preset;
    this.applyPreset();
    this.lastInteract = performance.now();
  }

  onResize(): void {
    this.applyPreset();
  }

  private applyPreset(): void {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (this.preset === 'home') {
      this.tTheta = 0.92;
      this.tPhi = 1.16;
      this.tDist = Math.max(50, Math.min(110, 42 / (0.38 * 0.828 * aspect)));
      this.tTarget.set(-8.0, -0.5, 10.5);
    } else {
      this.tTheta = 0.72;
      this.tPhi = 1.1;
      this.tDist = Math.max(38, Math.min(95, 42 / (0.5 * 0.828 * aspect)));
      this.tTarget.set(0, 0, 0);
    }
  }

  update(dt: number): void {
    const now = performance.now();
    if (this.autoRotate && !this.dragging && now - this.lastInteract > 2600) {
      this.tTheta += 0.12 * dt;
    }
    const k = 1 - Math.exp(-dt * 5.5);
    this.theta += (this.tTheta - this.theta) * k;
    this.phi += (this.tPhi - this.phi) * k;
    this.dist += (this.tDist - this.dist) * k;
    this.target.lerp(this.tTarget, k);

    const sp = Math.sin(this.phi);
    const cp = Math.cos(this.phi);
    const x = this.target.x + this.dist * sp * Math.sin(this.theta);
    const y = this.target.y + this.dist * cp;
    const z = this.target.z + this.dist * sp * Math.cos(this.theta);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.target);
  }
}
