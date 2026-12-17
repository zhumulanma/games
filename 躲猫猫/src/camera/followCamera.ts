import * as THREE from 'three';
import { CONFIG } from '../config';

const { width: W, depth: D } = CONFIG.world;

/** 第三人称弹簧跟随镜头（类似 CS 的越肩第三人称） */
export class FollowCamera {
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private started = false;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  update(dt: number, target: THREE.Vector3, radius: number, yaw: number, pitch: number, speed: number) {
    const dist = 2.6 + radius * 4.0;
    const cosP = Math.cos(pitch);

    this.desired.set(
      target.x + Math.sin(yaw) * cosP * dist,
      target.y + Math.sin(pitch) * dist + 0.3,
      target.z + Math.cos(yaw) * cosP * dist,
    );

    // 别穿到房间外面去；高台上也不越过墙顶
    this.desired.x = THREE.MathUtils.clamp(this.desired.x, 0.35, W - 0.35);
    this.desired.z = THREE.MathUtils.clamp(this.desired.z, 0.35, D - 0.35);
    this.desired.y = Math.max(this.desired.y, 0.55);
    this.desired.y = Math.min(this.desired.y, CONFIG.world.wallHeight - 0.15);

    this.targetLook.set(target.x, target.y + radius * 0.4, target.z);

    if (!this.started) {
      this.pos.copy(this.desired);
      this.look.copy(this.targetLook);
      this.started = true;
    } else {
      this.pos.lerp(this.desired, 1 - Math.exp(-dt * 9));
      this.look.lerp(this.targetLook, 1 - Math.exp(-dt * 14));
    }

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);

    const targetFov = 58 + Math.min(speed / 4.2, 1) * 6;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 6));
      this.camera.updateProjectionMatrix();
    }
  }

  snap() {
    this.started = false;
  }
}
