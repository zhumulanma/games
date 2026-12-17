import * as THREE from 'three';
import { canvasToTexture } from '../platform/texture';

/** 场景中标记当前最优先可缠绕目标的光环（始终面向相机，不被遮挡） */
export class TargetHighlight {
  private readonly sprite: THREE.Sprite;
  private readonly material: THREE.SpriteMaterial;
  private readonly texture: THREE.Texture;
  private readonly scene: THREE.Scene;
  private t = 0;
  private baseSize = 1;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.translate(64, 64);
    ctx.shadowColor = 'rgba(255, 255, 255, 0.95)';
    ctx.shadowBlur = 12;

    // 外圈圆环
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 43, 0, Math.PI * 2);
    ctx.stroke();

    // 内圈虚线环
    ctx.lineWidth = 3;
    ctx.setLineDash([9, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, 31, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 四个方向刻度
    ctx.lineWidth = 5;
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(0, -52);
      ctx.lineTo(0, -38);
      ctx.stroke();
      ctx.restore();
    }

    // 中心点
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();

    this.texture = canvasToTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.SpriteMaterial({
      map: this.texture,
      color: 0xffd166,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
    });
    this.sprite = new THREE.Sprite(this.material);
    this.sprite.visible = false;
    this.sprite.renderOrder = 999;
    this.scene.add(this.sprite);
  }

  show(x: number, y: number, z: number, size: number, color: number) {
    this.baseSize = size;
    this.sprite.position.set(x, y, z);
    this.material.color.setHex(color);
    this.sprite.visible = true;
  }

  hide() {
    this.sprite.visible = false;
  }

  update(dt: number) {
    if (!this.sprite.visible) return;
    this.t += dt;
    const pulse = 1 + Math.sin(this.t * 7) * 0.08;
    const s = this.baseSize * pulse;
    this.sprite.scale.set(s, s, 1);
    this.material.opacity = 0.78 + Math.sin(this.t * 7) * 0.18;
  }

  dispose() {
    this.scene.remove(this.sprite);
    this.texture.dispose();
    this.material.dispose();
  }
}
