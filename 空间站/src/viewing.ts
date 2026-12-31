import * as THREE from 'three';
import { EnvironmentHandle } from './environment';

export type ViewTarget = 'earth' | 'moon' | 'stars';
export type ViewPerspective = 'porthole' | 'eva';

export interface ViewingState {
  target: ViewTarget;
  perspective: ViewPerspective;
  timeScale: number;
  sunlit: boolean;
  sunrise: number;
  sunset: number;
  orbits: number;
  simTime: number;
}

const ORBIT_PERIOD = 5520; // 约 92 分钟绕地球一圈
const SUN_PHASE = 0.6;
const PHASE0 = 0.385;

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function buildPortholeRig(): THREE.Group {
  const rig = new THREE.Group();
  rig.position.set(0, 0, -1.0);
  const maskMat = new THREE.MeshBasicMaterial({ color: 0x0a1018, side: THREE.DoubleSide });
  const frameMat = new THREE.MeshBasicMaterial({ color: 0x2c3949 });
  const bevelMat = new THREE.MeshBasicMaterial({ color: 0x9fb6cc });
  const glassMat = new THREE.MeshBasicMaterial({
    color: 0x8fd0ff,
    transparent: true,
    opacity: 0.06,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  const mask = new THREE.Mesh(new THREE.RingGeometry(0.5, 4.2, 64), maskMat);
  mask.position.z = 0.01;
  rig.add(mask);

  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 16, 64), frameMat);
  rig.add(frame);

  const bevel = new THREE.Mesh(new THREE.TorusGeometry(0.455, 0.018, 10, 64), bevelMat);
  bevel.position.z = 0.025;
  rig.add(bevel);

  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.46, 48), glassMat);
  glass.position.z = -0.01;
  rig.add(glass);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const bolt = new THREE.Mesh(new THREE.CircleGeometry(0.018, 10), bevelMat);
    bolt.position.set(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0.062);
    rig.add(bolt);
  }
  return rig;
}

export class ViewingMode {
  readonly state: ViewingState = {
    target: 'earth',
    perspective: 'porthole',
    timeScale: 1,
    sunlit: true,
    sunrise: 0,
    sunset: 0,
    orbits: 0,
    simTime: 0
  };
  active = false;
  private camera: THREE.PerspectiveCamera;
  private env: EnvironmentHandle;
  private stationRoot: THREE.Object3D;
  private portholeRig: THREE.Group;
  private dom: HTMLElement;
  private basePos = new THREE.Vector3();
  private baseDir = new THREE.Vector3();
  private lookTarget = new THREE.Vector3();
  private targetQ = new THREE.Quaternion();
  private offsetQ = new THREE.Quaternion();
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private mat = new THREE.Matrix4();
  private up = new THREE.Vector3(0, 1, 0);
  private yawOff = 0;
  private pitchOff = 0;
  private dragId = -1;
  private lastX = 0;
  private lastY = 0;
  private elapsed = 0;

  constructor(camera: THREE.PerspectiveCamera, env: EnvironmentHandle, stationRoot: THREE.Object3D, dom: HTMLElement) {
    this.camera = camera;
    this.env = env;
    this.stationRoot = stationRoot;
    this.dom = dom;
    this.portholeRig = buildPortholeRig();
    this.portholeRig.visible = false;
    camera.add(this.portholeRig);
    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('pointercancel', this.onUp);
  }

  private onDown = (ev: PointerEvent): void => {
    if (!this.active) return;
    if (ev.target !== this.dom) return;
    this.dragId = ev.pointerId;
    this.lastX = ev.clientX;
    this.lastY = ev.clientY;
    try {
      this.dom.setPointerCapture(ev.pointerId);
    } catch (e) {
      // 忽略不支持指针捕获的环境
    }
  };

  private onMove = (ev: PointerEvent): void => {
    if (!this.active || ev.pointerId !== this.dragId) return;
    const dx = ev.clientX - this.lastX;
    const dy = ev.clientY - this.lastY;
    this.lastX = ev.clientX;
    this.lastY = ev.clientY;
    this.yawOff = clamp(this.yawOff - dx * 0.0038, -1.1, 1.1);
    this.pitchOff = clamp(this.pitchOff - dy * 0.0038, -0.9, 0.9);
  };

  private onUp = (ev: PointerEvent): void => {
    if (ev.pointerId === this.dragId) this.dragId = -1;
  };

  enter(perspective: ViewPerspective, target: ViewTarget): void {
    this.state.perspective = perspective;
    this.state.target = target;
    this.state.timeScale = 1;
    this.state.sunlit = true;
    this.state.sunrise = 0;
    this.state.sunset = 0;
    this.state.orbits = 0;
    this.state.simTime = 0;
    this.yawOff = 0;
    this.pitchOff = 0;
    this.dragId = -1;
    this.elapsed = 0;
    this.active = true;
    this.env.timeScale = 1;
    this.env.setLightLevel(1);
    this.applyVisibility();
    this.computePose();
    this.camera.position.copy(this.basePos);
    this.camera.quaternion.copy(this.targetQ);
  }

  exit(): void {
    this.active = false;
    this.dragId = -1;
    this.portholeRig.visible = false;
    this.stationRoot.visible = true;
    this.env.timeScale = 1;
    this.env.setLightLevel(1);
  }

  setTarget(target: ViewTarget): void {
    this.state.target = target;
    this.yawOff = 0;
    this.pitchOff = 0;
  }

  setPerspective(p: ViewPerspective): void {
    this.state.perspective = p;
    this.yawOff = 0;
    this.pitchOff = 0;
    this.applyVisibility();
  }

  setTimeScale(scale: number): void {
    this.state.timeScale = scale;
    this.env.timeScale = scale;
  }

  simTimeText(): string {
    const totalMin = Math.floor(this.state.simTime / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${h} 小时 ${m} 分`;
  }

  private applyVisibility(): void {
    this.portholeRig.visible = this.active && this.state.perspective === 'porthole';
    this.stationRoot.visible = this.active && this.state.perspective === 'eva';
  }

  private computePose(): void {
    const target = this.state.target;
    if (this.state.perspective === 'porthole') {
      this.basePos.set(0, 0, 0);
      if (target === 'earth') {
        this.baseDir.set(0, -0.64, -0.77).normalize();
      } else if (target === 'moon') {
        this.baseDir.set(-430, 170, -540).normalize();
      } else {
        this.baseDir.set(0.25, 0.55, -0.8).normalize();
      }
    } else {
      const ang = 0.62 + this.elapsed * 0.022;
      this.basePos.set(Math.cos(ang) * 22, 14.5, Math.sin(ang) * 24);
      if (target === 'earth') {
        this.baseDir.set(-this.basePos.x, -3 - this.basePos.y, -this.basePos.z).normalize();
      } else if (target === 'moon') {
        this.baseDir.set(-430 - this.basePos.x, 170 - this.basePos.y, -540 - this.basePos.z).normalize();
      } else {
        this.baseDir.set(0.3, 0.55, -0.78).normalize();
      }
    }
    this.lookTarget.copy(this.basePos).add(this.baseDir);
    this.mat.lookAt(this.basePos, this.lookTarget, this.up);
    this.targetQ.setFromRotationMatrix(this.mat);
    this.euler.set(this.pitchOff, this.yawOff, 0, 'YXZ');
    this.offsetQ.setFromEuler(this.euler);
    this.targetQ.multiply(this.offsetQ);
  }

  update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;
    const scaled = dt * this.state.timeScale;
    this.state.simTime += scaled;
    const phase = this.state.simTime / ORBIT_PERIOD + PHASE0;
    const orbits = Math.floor(phase);
    const frac = phase - orbits;
    const sunlit = Math.sin(frac * Math.PI * 2 + SUN_PHASE) > 0;
    if (sunlit !== this.state.sunlit) {
      if (sunlit) this.state.sunrise += 1;
      else this.state.sunset += 1;
      this.state.sunlit = sunlit;
      this.env.setLightLevel(sunlit ? 1 : 0.12);
    }
    this.state.orbits = orbits;
    this.env.timeScale = this.state.timeScale;
    this.computePose();
    const k = 1 - Math.exp(-dt * 2.8);
    this.camera.position.lerp(this.basePos, k);
    this.camera.quaternion.slerp(this.targetQ, k);
    this.applyVisibility();
  }
}
