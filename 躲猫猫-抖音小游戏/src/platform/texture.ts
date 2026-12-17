import * as THREE from 'three';

/**
 * 把离屏 2D 画布转成 DataTexture。
 * 小游戏 WebGL 对 canvas 源纹理的支持不统一，直接读取像素数据最稳妥。
 */
export function canvasToTexture(canvas: any, srgb = true): THREE.Texture {
  try {
    const w = canvas.width as number;
    const h = canvas.height as number;
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, w, h);
    const src = img.data as Uint8ClampedArray;
    const rowBytes = w * 4;
    const flipped = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) {
      const from = (h - 1 - y) * rowBytes;
      flipped.set(src.subarray(from, from + rowBytes), y * rowBytes);
    }
    const tex = new THREE.DataTexture(flipped, w, h, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  } catch (err) {
    console.warn('[平台] 画布转 DataTexture 失败，回退 CanvasTexture', err);
    const tex = new THREE.CanvasTexture(canvas);
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
