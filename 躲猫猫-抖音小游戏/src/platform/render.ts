import * as THREE from 'three';
import { createOffscreenGLCanvas, viewport } from './runtime';

/** 3D 渲染到离屏画布的分辨率倍率（主画布再放大合成，兼顾清晰度与性能） */
export const RENDER_SCALE = 0.9;

export interface GameRenderView {
  renderer: THREE.WebGLRenderer;
  glCanvas: any;
  glKind: 'webgl2' | 'webgl';
  resize(): void;
}

function pixelSize(): { w: number; h: number } {
  return {
    w: Math.max(1, Math.round(viewport.width * RENDER_SCALE * viewport.dpr)),
    h: Math.max(1, Math.round(viewport.height * RENDER_SCALE * viewport.dpr)),
  };
}

let sharedView: GameRenderView | null = null;

/** 小游戏内只创建一个离屏 WebGL 上下文，重开与返回菜单复用 */
export function getSharedRenderView(): GameRenderView {
  if (!sharedView) sharedView = createGameRenderView();
  sharedView.resize();
  return sharedView;
}

export function createGameRenderView(): GameRenderView {
  const initial = pixelSize();
  const info = createOffscreenGLCanvas(initial.w, initial.h);
  if (!info) throw new Error('当前环境不支持 WebGL');
  if (info.kind !== 'webgl2') {
    console.warn('[渲染] 仅获取到 WebGL1 上下文，three.js r169 需要 WebGL2，可能无法正常渲染');
  }
  const gl = info.context as WebGL2RenderingContext;
  if (typeof (gl as any).getContextAttributes !== 'function') {
    try {
      (gl as any).getContextAttributes = () => ({
        alpha: false,
        depth: true,
        stencil: true,
        antialias: true,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch {
      // ignore
    }
  }
  if (!(gl as any).canvas) {
    try {
      (gl as any).canvas = info.canvas;
    } catch {
      // ignore
    }
  }

  const renderer = new THREE.WebGLRenderer({
    canvas: info.canvas as HTMLCanvasElement,
    context: gl,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setPixelRatio(1);
  renderer.setSize(initial.w, initial.h, false);

  return {
    renderer,
    glCanvas: info.canvas,
    glKind: info.kind,
    resize() {
      const size = pixelSize();
      renderer.setSize(size.w, size.h, false);
    },
  };
}
