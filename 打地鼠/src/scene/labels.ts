import * as THREE from 'three';

/** 生成始终面向相机的文字标签 */
export function makeTextSprite(
  text: string,
  options: {
    color?: string;
    bg?: string;
    fontSize?: number;
    padding?: number;
    scale?: number;
    bold?: boolean;
  } = {}
): THREE.Sprite {
  const color = options.color ?? '#e8f6ff';
  const fontSize = options.fontSize ?? 44;
  const padding = options.padding ?? 18;
  const bold = options.bold ?? true;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not supported');

  const font = `${bold ? '700' : '500'} ${fontSize}px "Segoe UI", "Microsoft YaHei", sans-serif`;
  ctx.font = font;
  const metrics = ctx.measureText(text);
  canvas.width = Math.ceil(metrics.width + padding * 2);
  canvas.height = fontSize + padding * 2;

  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas 2D not supported');
  c.font = font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';

  if (options.bg) {
    c.fillStyle = options.bg;
    const r = canvas.height / 2;
    c.beginPath();
    c.moveTo(r, 0);
    c.arcTo(canvas.width, 0, canvas.width, canvas.height, r);
    c.arcTo(canvas.width, canvas.height, 0, canvas.height, r);
    c.arcTo(0, canvas.height, 0, 0, r);
    c.arcTo(0, 0, canvas.width, 0, r);
    c.closePath();
    c.fill();
  }

  c.fillStyle = color;
  c.fillText(text, canvas.width / 2, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  const baseScale = options.scale ?? 0.012;
  sprite.scale.set(canvas.width * baseScale, canvas.height * baseScale, 1);
  sprite.userData.isLabel = true;
  return sprite;
}
