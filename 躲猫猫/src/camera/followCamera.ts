import * as THREE from 'three';
import { CONFIG } from '../config';

const { width: W, depth: D } = CONFIG.world;

/** 第三人称跟随镜头：更高更远的斜俯视角，便于观察房间与猫的动向 */
export class FollowCamera {
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private started = false;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  update(dt: number, target: THREE.Vector3, radius: number, yaw: number, pitch: number, speed: number) {
    const dist = 4.2 + radius * 3.2;
    const cosP = Math.cos(pitch);

    this.desired.set(
      target.x + Math.sin(yaw) * cosP * dist,
      target.y + Math.sin(pitch) * dist + 0.35,
      target.z + Math.cos(yaw) * cosP * dist,
    );

    // 允许镜头越出房间侧墙，配合墙面淡出，玩家贴墙时也能正常观察房间和远处的猫
    const maxOut = 5.5;
    this.desired.x = THREE.MathUtils.clamp(this.desired.x, -maxOut, W + maxOut);
    this.desired.z = THREE.MathUtils.clamp(this.desired.z, -maxOut, D + maxOut);
    this.desired.y = Math.max(this.desired.y, 0.6);
    this.desired.y = Math.min(this.desired.y, CONFIG.world.wallHeight - 0.18);

    this.targetLook.set(target.x, target.y + radius * 0.35, target.z);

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

    const targetFov = 62 + Math.min(speed / 4.2, 1) * 5;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 6));
      this.camera.updateProjectionMatrix();
    }
  }

  snap() {
    this.started = false;
  }
}
