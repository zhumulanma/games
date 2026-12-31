import * as THREE from 'three';
import { EVA_TASKS, EVA_TASK_MAP, EvaTaskDef } from './evaData';

export interface EvaCallbacks {
  onRepairProgress(id: string, progress: number): void;
  onRepairDone(id: string): void;
}

interface Solid {
  a: THREE.Vector3;
  b: THREE.Vector3;
  r: number;
}

interface TaskVisual {
  def: EvaTaskDef;
  group: THREE.Group;
  indicatorMat: THREE.MeshStandardMaterial;
  beacon: THREE.Mesh;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  ringT: number;
  phase: number;
}

function v(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z);
}

// 舱体碰撞简化体（世界坐标，空间站处于对接状态）
const SOLIDS: Solid[] = [
  { a: v(0, 0, -3.2), b: v(0, 0, 2.8), r: 2.1 },
  { a: v(0, 0, -4.5), b: v(0, 0, -3.2), r: 1.5 },
  { a: v(0, 0, -8.3), b: v(0, 0, -4.5), r: 1.32 },
  { a: v(0, 0, 2.8), b: v(0, 0, 5.25), r: 1.42 },
  { a: v(0, 0, 6.7), b: v(0, 0, 6.7), r: 1.5 },
  { a: v(2.5, 0, 6.7), b: v(17.1, 0, 6.7), r: 2.1 },
  { a: v(17.1, 0, 6.7), b: v(19.4, 0, 6.7), r: 1.5 },
  { a: v(-19.4, 0, 6.7), b: v(-15.7, 0, 6.7), r: 1.5 },
  { a: v(-15.7, 0, 6.7), b: v(-2.5, 0, 6.7), r: 2.1 },
  { a: v(0, 0, 8.2), b: v(0, 0, 16.8), r: 1.36 },
  { a: v(0, 0, -8.3), b: v(0, 0, -18.9), r: 1.75 },
  { a: v(2.6, 0, -5.6), b: v(9.6, 0, -5.6), r: 0.5 },
  { a: v(-2.6, 0, -5.6), b: v(-9.6, 0, -5.6), r: 0.5 },
  { a: v(18.2, 0, 9.9), b: v(18.2, 0, 19.7), r: 0.5 },
  { a: v(18.2, 0, -6.3), b: v(18.2, 0, 3.5), r: 0.5 },
  { a: v(-18.2, 0, 9.9), b: v(-18.2, 0, 19.7), r: 0.5 },
  { a: v(-18.2, 0, -6.3), b: v(-18.2, 0, 3.5), r: 0.5 },
  { a: v(2.9, 0, 15.6), b: v(7.9, 0, 15.6), r: 0.5 },
  { a: v(-2.9, 0, 15.6), b: v(-7.9, 0, 15.6), r: 0.5 },
  { a: v(2.8, 0, -17.4), b: v(8.8, 0, -17.4), r: 0.5 },
  { a: v(-2.8, 0, -17.4), b: v(-8.8, 0, -17.4), r: 0.5 }
];

const START_POS = new THREE.Vector3(15.6, 5.8, 6.7);
const START_YAW = Math.PI / 2;
const START_PITCH = -0.32;
const AIRLOCK_WORLD = new THREE.Vector3(15.6, 2.3, 6.7);
const MOVE_SPEED = 3.8;
const SUIT_R = 0.45;
const RANGE = 32;
const INTERACT_DIST = 4.8;

export class EvaMode {
  readonly root = new THREE.Group();
  active = false;
  paused = false;

  private camera: THREE.PerspectiveCamera;
  private dom: HTMLElement;
  private cb: EvaCallbacks;
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private yaw = START_YAW;
  private pitch = START_PITCH;
  private keys: Record<string, boolean> = {};
  private joyX = 0;
  private joyY = 0;
  private dragId = -1;
  private lastX = 0;
  private lastY = 0;
  private elapsed = 0;

  private visuals: Record<string, TaskVisual> = {};
  private doneSet: Record<string, boolean> = {};
  private repairing: { id: string; t: number; duration: number } | null = null;

  private glove: THREE.Group;
  private tether: THREE.Line;
  private tetherGeo: THREE.BufferGeometry;

  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement, cb: EvaCallbacks) {
    this.camera = camera;
    this.dom = dom;
    this.cb = cb;
    this.root.visible = false;

    this.buildTasks();

    this.glove = this.buildGlove();
    camera.add(this.glove);

    this.tetherGeo = new THREE.BufferGeometry();
    this.tetherGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const tetherMat = new THREE.LineBasicMaterial({ color: 0xe8b93f, transparent: true, opacity: 0.85 });
    this.tether = new THREE.Line(this.tetherGeo, tetherMat);
    this.tether.frustumCulled = false;
    this.tether.visible = false;
    this.root.add(this.tether);

    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('pointercancel', this.onUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private buildTasks(): void {
    const white = new THREE.MeshStandardMaterial({ color: 0xe8edf2, metalness: 0.2, roughness: 0.55 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x4b5666, metalness: 0.5, roughness: 0.45 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xc79a3f, metalness: 0.75, roughness: 0.35 });
    const panel = new THREE.MeshStandardMaterial({ color: 0x16407e, metalness: 0.4, roughness: 0.4 });

    let idx = 0;
    for (const def of EVA_TASKS) {
      const group = new THREE.Group();
      group.position.set(def.pos[0], def.pos[1], def.pos[2]);

      if (def.id === 'wing') {
        const p = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 1.7), panel);
        group.add(p);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 1.82), dark);
        frame.position.y = -0.07;
        group.add(frame);
        const conn = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.3), gold);
        conn.position.set(0.3, 0.14, 0.6);
        group.add(conn);
      } else if (def.id === 'box') {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.6, 0.75), white);
        group.add(b);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.08, 0.79), gold);
        lid.position.y = 0.18;
        group.add(lid);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.4), dark);
        handle.position.set(0.5, 0, 0);
        group.add(handle);
      } else if (def.id === 'arm') {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.36, 0.55), dark);
        group.add(b);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 8, 20), gold);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.2;
        group.add(ring);
      } else {
        const b = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.8, 0.95), white);
        group.add(b);
        const s1 = new THREE.Mesh(new THREE.BoxGeometry(1.19, 0.84, 0.12), dark);
        s1.position.z = 0.26;
        group.add(s1);
        const s2 = s1.clone();
        s2.position.z = -0.26;
        group.add(s2);
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.06), gold);
        p.position.set(0, 0.05, 0.49);
        group.add(p);
      }

      const indicatorMat = new THREE.MeshStandardMaterial({
        color: 0x4a1a12,
        emissive: 0xff5a3c,
        emissiveIntensity: 1.4,
        roughness: 0.4,
        metalness: 0.1
      });
      const indicator = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), indicatorMat);
      indicator.position.set(0.45, 0.42, 0.45);
      group.add(indicator);

      const beaconMat = new THREE.MeshBasicMaterial({ color: 0x6fe3b0, transparent: true, opacity: 0.85 });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), beaconMat);
      beacon.position.copy(indicator.position);
      beacon.visible = false;
      group.add(beacon);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x6fe3b0,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 8, 32), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 0.2, 0);
      ring.visible = false;
      group.add(ring);

      this.root.add(group);
      this.visuals[def.id] = {
        def,
        group,
        indicatorMat,
        beacon,
        ring,
        ringMat,
        ringT: 0,
        phase: idx * 1.7
      };
      idx++;
    }
  }

  private buildGlove(): THREE.Group {
    const g = new THREE.Group();
    const mk = (color: number, metalness: number, roughness: number) =>
      new THREE.MeshStandardMaterial({ color, metalness, roughness, depthTest: false });
    const white = mk(0xf0f3f6, 0.05, 0.65);
    const blue = mk(0x2a6fb8, 0.2, 0.5);
    const gold = mk(0xd0a040, 0.7, 0.35);
    const up = new THREE.Vector3(0, 1, 0);
    const zAxis = new THREE.Vector3(0, 0, 1);
    const parts: THREE.Mesh[] = [];

    const addLimb = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): void => {
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 2), 4, 10), mat);
      mesh.position.copy(a).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(up, dir.normalize());
      parts.push(mesh);
    };

    const shoulder = new THREE.Vector3(0.66, -0.62, -0.38);
    const elbow = new THREE.Vector3(0.46, -0.36, -0.62);
    const wrist = new THREE.Vector3(0.3, -0.2, -0.84);
    const hand = new THREE.Vector3(0.22, -0.14, -0.98);

    addLimb(shoulder, elbow, 0.085, white);
    addLimb(elbow, wrist, 0.075, white);

    const cuffDir = new THREE.Vector3().subVectors(wrist, elbow).normalize();
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.02, 8, 20), blue);
    cuff.position.copy(wrist);
    cuff.quaternion.setFromUnitVectors(zAxis, cuffDir);
    parts.push(cuff);

    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.15, 0.17), white);
    palm.position.copy(hand);
    palm.quaternion.setFromUnitVectors(up, cuffDir);
    parts.push(palm);

    const toolStart = new THREE.Vector3(0.24, -0.12, -1.0);
    const toolEnd = new THREE.Vector3(0.12, 0.03, -1.16);
    addLimb(toolStart, toolEnd, 0.02, gold);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.07), gold);
    head.position.copy(toolEnd);
    parts.push(head);

    for (const m of parts) {
      m.renderOrder = 999;
      g.add(m);
    }
    g.scale.setScalar(0.82);
    g.position.set(0.1, -0.05, 0);
    g.visible = false;
    return g;
  }

  private onKeyDown = (ev: KeyboardEvent): void => {
    if (!this.active) return;
    const code = ev.code;
    if (
      code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
      code === 'KeyQ' || code === 'KeyE' ||
      code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight'
    ) {
      this.keys[code] = true;
      ev.preventDefault();
    }
  };

  private onKeyUp = (ev: KeyboardEvent): void => {
    this.keys[ev.code] = false;
  };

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
    this.yaw -= dx * 0.004;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - dy * 0.004));
  };

  private onUp = (ev: PointerEvent): void => {
    if (ev.pointerId === this.dragId) this.dragId = -1;
  };

  enter(doneIds: string[]): void {
    this.pos.copy(START_POS);
    this.vel.set(0, 0, 0);
    this.yaw = START_YAW;
    this.pitch = START_PITCH;
    this.keys = {};
    this.joyX = 0;
    this.joyY = 0;
    this.dragId = -1;
    this.paused = false;
    this.elapsed = 0;
    this.repairing = null;
    this.doneSet = {};
    for (const id of doneIds) this.doneSet[id] = true;
    for (const key of Object.keys(this.visuals)) {
      const v = this.visuals[key];
      v.ringT = 0;
      v.ring.visible = false;
      this.applyDoneVisual(key);
    }
    this.active = true;
    this.root.visible = true;
    this.glove.visible = true;
    this.tether.visible = true;
    this.applyCamera();
    this.updateTether();
  }

  exit(): void {
    this.active = false;
    this.repairing = null;
    this.dragId = -1;
    this.keys = {};
    this.root.visible = false;
    this.glove.visible = false;
    this.tether.visible = false;
  }

  setJoystick(x: number, y: number): void {
    this.joyX = Math.max(-1, Math.min(1, x));
    this.joyY = Math.max(-1, Math.min(1, y));
  }

  isDone(id: string): boolean {
    return !!this.doneSet[id];
  }

  distanceTo(id: string): number {
    const def = EVA_TASK_MAP[id];
    if (!def) return 999;
    this.tmpA.set(def.pos[0], def.pos[1], def.pos[2]);
    return this.pos.distanceTo(this.tmpA);
  }

  startRepair(id: string): boolean {
    if (!this.active || this.repairing) return false;
    if (this.doneSet[id]) return false;
    const def = EVA_TASK_MAP[id];
    if (!def) return false;
    if (this.distanceTo(id) > INTERACT_DIST) return false;
    this.repairing = { id, t: 0, duration: def.duration };
    return true;
  }

  private applyDoneVisual(id: string): void {
    const v = this.visuals[id];
    if (!v) return;
    const done = !!this.doneSet[id];
    v.indicatorMat.color.setHex(done ? 0x0f3a26 : 0x4a1a12);
    v.indicatorMat.emissive.setHex(done ? 0x45ffa0 : 0xff5a3c);
    v.indicatorMat.emissiveIntensity = done ? 1.8 : 1.2;
    v.beacon.visible = done;
  }

  private markDone(id: string): void {
    this.doneSet[id] = true;
    this.applyDoneVisual(id);
    const v = this.visuals[id];
    if (v) {
      v.ringT = 0.0001;
      v.ring.visible = true;
      v.ring.scale.setScalar(1);
    }
  }

  private applyCamera(): void {
    this.camera.position.copy(this.pos);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  private closestOnSeg(a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3, out: THREE.Vector3): void {
    this.tmpDir.copy(b).sub(a);
    const len2 = this.tmpDir.lengthSq();
    if (len2 < 1e-6) {
      out.copy(a);
      return;
    }
    let t = ((p.x - a.x) * this.tmpDir.x + (p.y - a.y) * this.tmpDir.y + (p.z - a.z) * this.tmpDir.z) / len2;
    t = Math.max(0, Math.min(1, t));
    out.copy(a).addScaledVector(this.tmpDir, t);
  }

  private resolveCollisions(): void {
    for (const s of SOLIDS) {
      this.closestOnSeg(s.a, s.b, this.pos, this.tmpA);
      const minR = s.r + SUIT_R;
      this.tmpB.copy(this.pos).sub(this.tmpA);
      const d = this.tmpB.length();
      if (d < minR) {
        if (d < 1e-4) this.tmpB.set(0, 1, 0);
        else this.tmpB.multiplyScalar(1 / d);
        this.pos.copy(this.tmpA).addScaledVector(this.tmpB, minR);
        const vn = this.vel.dot(this.tmpB);
        if (vn < 0) this.vel.addScaledVector(this.tmpB, -vn);
      }
    }
    const dist = this.pos.length();
    if (dist > RANGE) {
      const nx = this.pos.x / dist;
      const ny = this.pos.y / dist;
      const nz = this.pos.z / dist;
      this.pos.multiplyScalar(RANGE / dist);
      const vn = this.vel.x * nx + this.vel.y * ny + this.vel.z * nz;
      if (vn > 0) {
        this.vel.x -= vn * nx;
        this.vel.y -= vn * ny;
        this.vel.z -= vn * nz;
      }
    }
  }

  private updateTether(): void {
    const attr = this.tetherGeo.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    arr[0] = AIRLOCK_WORLD.x;
    arr[1] = AIRLOCK_WORLD.y;
    arr[2] = AIRLOCK_WORLD.z;
    arr[3] = this.pos.x;
    arr[4] = this.pos.y - 0.3;
    arr[5] = this.pos.z;
    attr.needsUpdate = true;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;

    if (this.repairing) {
      this.repairing.t += dt;
      const p = Math.min(1, this.repairing.t / this.repairing.duration);
      this.cb.onRepairProgress(this.repairing.id, p);
      if (p >= 1) {
        const id = this.repairing.id;
        this.repairing = null;
        this.markDone(id);
        this.cb.onRepairDone(id);
      }
    }

    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const fwdX = -sy * cp;
    const fwdY = sp;
    const fwdZ = -cy * cp;
    const rightX = cy;
    const rightZ = -sy;

    let f = 0;
    let s = 0;
    let u = 0;
    if (!this.paused && !this.repairing) {
      const k = this.keys;
      if (k['KeyW'] || k['ArrowUp']) f += 1;
      if (k['KeyS'] || k['ArrowDown']) f -= 1;
      if (k['KeyD'] || k['ArrowRight']) s += 1;
      if (k['KeyA'] || k['ArrowLeft']) s -= 1;
      if (k['KeyE']) u += 1;
      if (k['KeyQ']) u -= 1;
      f += -this.joyY;
      s += this.joyX;
    }

    let dx = fwdX * f + rightX * s;
    let dy = fwdY * f + u;
    let dz = fwdZ * f + rightZ * s;
    const mag = Math.hypot(dx, dy, dz);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
      dz /= mag;
    }
    const tx = dx * MOVE_SPEED;
    const ty = dy * MOVE_SPEED;
    const tz = dz * MOVE_SPEED;
    const kk = 1 - Math.exp(-dt * (this.repairing ? 8 : 3.4));
    this.vel.x += (tx - this.vel.x) * kk;
    this.vel.y += (ty - this.vel.y) * kk;
    this.vel.z += (tz - this.vel.z) * kk;
    this.pos.addScaledVector(this.vel, dt);
    this.resolveCollisions();
    this.applyCamera();

    const speed = this.vel.length();
    this.glove.position.set(
      Math.sin(this.elapsed * 0.9) * 0.006,
      Math.sin(this.elapsed * 1.3) * 0.008 - Math.min(1, speed / MOVE_SPEED) * 0.02,
      0
    );
    this.updateTether();

    for (const key of Object.keys(this.visuals)) {
      const v = this.visuals[key];
      const done = !!this.doneSet[key];
      if (!done) {
        v.indicatorMat.emissiveIntensity = 1.1 + Math.sin(this.elapsed * 5 + v.phase) * 0.7;
      }
      if (v.ringT > 0) {
        v.ringT += dt;
        const t = v.ringT / 0.8;
        if (t >= 1) {
          v.ringT = 0;
          v.ring.visible = false;
        } else {
          v.ring.visible = true;
          v.ring.scale.setScalar(1 + t * 3.2);
          v.ringMat.opacity = (1 - t) * 0.85;
        }
      }
    }
  }
}
