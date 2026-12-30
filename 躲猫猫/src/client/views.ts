import * as THREE from 'three';
import { createYarnBallMesh, makeExposedThread } from '../player/ball';
import type { CatSnapshot, YarnSnapshot } from '../shared/protocol';
import { CatModel, type CatAnimState } from '../game/catModel';
import { CONFIG } from '../config';
import { sfx } from '../audio/sfx';
import { catVoice } from '../audio/catVoice';

/** 联机毛线球纯渲染视图 */
export class BallView {
  readonly mesh: THREE.Group;
  private readonly ring: THREE.Mesh;
  private readonly thread: THREE.Group;
  private ringT = 0;

  constructor(private readonly scene: THREE.Scene, color: number) {
    this.mesh = createYarnBallMesh(new THREE.Color(color));
    scene.add(this.mesh);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 1, 28),
      new THREE.MeshBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    scene.add(this.ring);

    this.thread = makeExposedThread(color);
    scene.add(this.thread);
  }

  update(x: number, y: number, z: number, vx: number, vz: number, diameter: number, exposed: boolean, eliminated: boolean, dt: number) {
    const radius = diameter / 2;
    this.mesh.visible = !eliminated;
    this.ring.visible = exposed && !eliminated;
    this.thread.visible = exposed && !eliminated;
    this.mesh.scale.setScalar(radius);
    this.mesh.position.set(x, y, z);

    const speed = Math.hypot(vx, vz);
    if (speed > 0.02 && !eliminated) {
      const axis = new THREE.Vector3(vz / speed, 0, -vx / speed);
      this.mesh.rotateOnWorldAxis(axis, (speed / Math.max(radius, 0.05)) * dt);
    }
    if (this.ring.visible) {
      this.ringT += dt;
      this.ring.position.set(x, 0.025, z);
      this.ring.scale.setScalar(radius * (1.55 + Math.sin(this.ringT * 9) * 0.12));

      this.thread.position.set(x, y, z);
      this.thread.rotation.set(
        Math.sin(this.ringT * 2.4) * 0.18,
        this.ringT * 0.9,
        Math.cos(this.ringT * 2.1) * 0.22,
      );
      this.thread.scale.setScalar(Math.max(1, radius / 0.15));
    }
  }

  dispose() {
    this.scene.remove(this.mesh, this.ring, this.thread);
    // 几何体在多个毛线球之间共享缓存，只释放本实例独有的材质与贴图
    for (const group of [this.mesh, this.thread]) {
      group.traverse((obj) => {
        const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (mat && !Array.isArray(mat)) {
          mat.map?.dispose();
          mat.dispose();
        }
      });
    }
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
  }
}

/** 联机猫视图：与服务端状态同步的骨骼动画 + 叫声 */
export class CatView {
  readonly group = new THREE.Group();
  private readonly model = new CatModel();
  private state: CatAnimState = 'PATROL';
  private stateT = 0;
  private readonly prevPos = new THREE.Vector3();
  private hasPos = false;
  private speed = 0;
  private meowT = 6 + Math.random() * 8;
  private batT = 0;
  private playFxIndex = 0;
  private readonly playFxAt = [0.08, 0.86, 1.78];
  private pounceDashFx = false;
  private wasAirborne = false;

  constructor(scene: THREE.Scene) {
    this.group.add(this.model.group);
    scene.add(this.group);
  }

  update(cat: CatSnapshot, dt: number, lookAt?: THREE.Vector3 | null) {
    if (!this.hasPos) {
      this.prevPos.set(cat.x, cat.y, cat.z);
      this.hasPos = true;
    }
    const inst = Math.hypot(cat.x - this.prevPos.x, cat.z - this.prevPos.z) / Math.max(dt, 1e-4);
    this.speed += (Math.min(inst, 8) - this.speed) * Math.min(1, dt * 12);
    this.prevPos.set(cat.x, cat.y, cat.z);

    const state = cat.state as CatAnimState;
    if (state !== this.state) {
      this.onStateChange(state);
      this.state = state;
      this.stateT = 0;
      this.pounceDashFx = false;
    }
    this.stateT += dt;

    // 扑击蓄力结束、冲刺开始
    if (state === 'POUNCE' && !this.pounceDashFx && this.stateT >= CONFIG.cat.pounceWindup) {
      this.pounceDashFx = true;
      catVoice.hiss();
      catVoice.growl();
      sfx.swipe();
      this.model.voice('hiss');
    }

    if (state === 'PATROL') {
      this.meowT -= dt;
      if (this.meowT <= 0) {
        this.meowT = 7 + Math.random() * 9;
        catVoice.meow(0);
        this.model.voice('meow');
      }
    } else if (state === 'PLAY') {
      while (this.playFxIndex < this.playFxAt.length && this.stateT >= this.playFxAt[this.playFxIndex]) {
        if (this.playFxIndex % 2 === 0) {
          catVoice.meow(0.12);
          this.model.voice('meow');
        } else {
          catVoice.chirp();
          this.model.voice('chirp');
        }
        this.playFxIndex++;
      }
      this.batT -= dt;
      if (this.batT <= 0) {
        this.batT = 0.36;
        catVoice.toy();
      }
    }

    const airborne = !!cat.airborne;
    if (airborne && !this.wasAirborne) sfx.catJump();
    if (!airborne && this.wasAirborne) catVoice.landing();
    this.wasAirborne = airborne;

    this.group.position.set(cat.x, cat.y, cat.z);
    this.group.rotation.y = cat.yaw;
    this.model.update(dt, {
      state,
      pouncePhase: state === 'POUNCE' ? (this.stateT < CONFIG.cat.pounceWindup ? 'windup' : 'dash') : undefined,
      speed: this.speed,
      t: this.stateT,
      airborne,
      lookAt: lookAt ?? null,
    });
  }

  private onStateChange(next: CatAnimState) {
    if (next === 'CHASE') {
      catVoice.yowl();
      this.model.voice('chirp');
    } else if (next === 'POUNCE') {
      sfx.chatter();
      this.model.voice('chatter');
    } else if (next === 'PLAY') {
      catVoice.purrStart();
      catVoice.meow(0.6);
      this.model.voice('meow');
      this.playFxIndex = 0;
      this.batT = 0.2;
    } else if (this.state === 'PLAY') {
      catVoice.purrStop();
    }
    if (this.state === 'POUNCE' && next === 'CHASE') {
      // 扑空：落地 + 懊恼叫声
      catVoice.landing();
      catVoice.pain();
    }
  }
}

const YARN_COLORS = [0xf2e2c4, 0xe79ab1, 0x8fd0c8, 0xbfa8e2, 0xf0c36a];

export function createYarnView(yarn: YarnSnapshot): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: YARN_COLORS[yarn.id % YARN_COLORS.length], roughness: 0.95 });
  const variant = yarn.id % 4;

  if (variant === 0) {
    const coils = 2 + (yarn.id % 2);
    for (let i = 0; i < coils; i++) {
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.032, 8, 18), mat);
      torus.rotation.x = Math.PI / 2 + Math.sin(yarn.id * 2.1 + i) * 0.12;
      torus.rotation.z = yarn.id * 1.7 + i;
      torus.position.set(Math.sin(i * 4.1) * 0.05, 0.06 + i * 0.012, Math.cos(i * 3.7) * 0.05);
      torus.castShadow = true;
      group.add(torus);
    }
  } else if (variant === 1) {
    for (let i = 0; i < 6; i++) {
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.06 + (i % 3) * 0.016, 0.02, 6, 12), mat);
      torus.position.set(Math.sin(i * 2.3) * 0.06, 0.05 + (i % 3) * 0.022, Math.cos(i * 1.9) * 0.06);
      torus.rotation.set(i * 1.1, i * 2.2, i * 0.7);
      torus.castShadow = true;
      group.add(torus);
    }
  } else if (variant === 2) {
    const a = (yarn.id % 7) * 0.6;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const d = i * 0.055;
      pts.push(new THREE.Vector3(Math.cos(a) * d, 0.028, Math.sin(a) * d));
    }
    const strand = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.022, 5, false), mat);
    strand.castShadow = true;
    group.add(strand);
  } else {
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a3b, roughness: 0.85 });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 10), wood);
    core.rotation.z = Math.PI / 2;
    core.position.y = 0.055;
    core.castShadow = true;
    group.add(core);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 14), mat);
      ring.rotation.y = Math.PI / 2;
      ring.position.set((i - 1) * 0.028, 0.055, 0);
      ring.castShadow = true;
      group.add(ring);
    }
  }

  group.position.set(yarn.x, yarn.y, yarn.z);
  return group;
}
