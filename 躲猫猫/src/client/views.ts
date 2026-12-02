import * as THREE from 'three';
import { makeExposedThread, makeYarnTexture } from '../player/ball';
import type { CatSnapshot, YarnSnapshot } from '../shared/protocol';

/** 联机毛线球纯渲染视图 */
export class BallView {
  readonly mesh: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly thread: THREE.Group;
  private ringT = 0;

  constructor(private readonly scene: THREE.Scene, color: number) {
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 20),
      new THREE.MeshStandardMaterial({ map: makeYarnTexture(new THREE.Color(color)), roughness: 0.95 }),
    );
    this.mesh.castShadow = true;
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
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
  }
}

/** 与单人猫造型一致的纯渲染视图 */
export class CatView {
  readonly group = new THREE.Group();

  constructor(scene: THREE.Scene) {
    const fur = new THREE.MeshStandardMaterial({ color: 0xd98e3f, roughness: 0.9 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xf4e3c9, roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x27272c, roughness: 0.55 });
    const addSphere = (color: THREE.Material, radius: number, x: number, y: number, z: number, scale?: [number, number, number]) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), color);
      mesh.position.set(x, y, z);
      if (scale) mesh.scale.set(...scale);
      mesh.castShadow = true;
      this.group.add(mesh);
    };
    addSphere(fur, 0.24, 0, 0.42, 0, [1.45, 0.95, 1]);
    addSphere(cream, 0.15, 0, 0.38, 0.16, [1, 0.9, 0.9]);
    addSphere(fur, 0.155, 0, 0.55, 0.33);
    addSphere(cream, 0.07, 0, 0.5, 0.45);
    for (const dx of [-0.09, 0.09]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.11, 4), fur);
      ear.position.set(dx, 0.68, 0.32);
      ear.rotation.z = dx > 0 ? -0.2 : 0.2;
      this.group.add(ear);
      addSphere(dark, 0.026, dx < 0 ? -0.062 : 0.062, 0.575, 0.455);
    }
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.022, 0.52, 8), fur);
    tail.position.set(0, 0.58, -0.33);
    tail.rotation.x = -0.9;
    this.group.add(tail);
    for (const dx of [-0.14, 0.14]) {
      for (const dz of [-0.16, 0.18]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.26, 0.075), fur);
        leg.position.set(dx, 0.14, dz);
        this.group.add(leg);
      }
    }
    scene.add(this.group);
  }

  update(cat: CatSnapshot) {
    this.group.position.set(cat.x, cat.y, cat.z);
    this.group.rotation.y = cat.yaw;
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
