/** 小游戏平台运行时：窗口尺寸、主 2D 画布、离屏 WebGL 画布、生命周期与存储 */

import { decorateCanvas, getTT, isTT } from './shim';

export interface ViewportInfo {
  width: number;
  height: number;
  dpr: number;
  safeTop: number;
  safeBottom: number;
  safeLeft: number;
  safeRight: number;
}

function readViewport(): ViewportInfo {
  const ttApi = getTT();
  if (isTT() && ttApi?.getSystemInfoSync) {
    try {
      const info = ttApi.getSystemInfoSync();
      const width = info.windowWidth || info.screenWidth || 375;
      const height = info.windowHeight || info.screenHeight || 667;
      const dpr = Math.min(Math.max(info.pixelRatio || 1, 1), 2);
      const safe = info.safeArea;
      const safeTop = safe ? Math.max(0, safe.top) : 0;
      const safeBottom = safe ? Math.max(0, height - safe.bottom) : 0;
      const safeLeft = safe ? Math.max(0, safe.left) : 0;
      const safeRight = safe ? Math.max(0, width - safe.right) : 0;
      return { width, height, dpr, safeTop, safeBottom, safeLeft, safeRight };
    } catch {
      // 回退默认尺寸
    }
  }
  const g = globalThis as any;
  if (g.innerWidth) {
    return {
      width: g.innerWidth,
      height: g.innerHeight,
      dpr: Math.min(g.devicePixelRatio || 1, 2),
      safeTop: 0,
      safeBottom: 0,
      safeLeft: 0,
      safeRight: 0,
    };
  }
  return { width: 375, height: 667, dpr: 2, safeTop: 0, safeBottom: 0, safeLeft: 0, safeRight: 0 };
}

export const viewport: ViewportInfo = readViewport();

let mainCanvas: any = null;
let mainCtx: CanvasRenderingContext2D | null = null;
let resizeListeners: (() => void)[] = [];

export function refreshViewport() {
  const next = readViewport();
  viewport.width = next.width;
  viewport.height = next.height;
  viewport.dpr = next.dpr;
  viewport.safeTop = next.safeTop;
  viewport.safeBottom = next.safeBottom;
  viewport.safeLeft = next.safeLeft;
  viewport.safeRight = next.safeRight;
  resizeMainCanvas();
  for (const cb of resizeListeners) cb();
}

/** 主画布必须是第一个 tt.createCanvas() 创建的画布（2D，上屏） */
export function initMainCanvas(): CanvasRenderingContext2D {
  if (mainCtx) return mainCtx;
  const ttApi = getTT();
  if (isTT() && ttApi?.createCanvas) {
    mainCanvas = decorateCanvas(ttApi.createCanvas());
  } else {
    mainCanvas = decorateCanvas(document.createElement('canvas'));
  }
  const ctx = mainCanvas.getContext('2d');
  if (!ctx) throw new Error('无法获取主画布 2D 上下文');
  mainCtx = ctx as CanvasRenderingContext2D;
  resizeMainCanvas();
  return mainCtx;
}

export function resizeMainCanvas() {
  if (!mainCanvas || !mainCtx) return;
  mainCanvas.width = Math.max(1, Math.floor(viewport.width * viewport.dpr));
  mainCanvas.height = Math.max(1, Math.floor(viewport.height * viewport.dpr));
  if (mainCanvas.style) {
    mainCanvas.style.width = `${viewport.width}px`;
    mainCanvas.style.height = `${viewport.height}px`;
  }
}

export function getMainCanvas(): any {
  return mainCanvas;
}

export function getMainContext(): CanvasRenderingContext2D {
  if (!mainCtx) initMainCanvas();
  return mainCtx!;
}

export interface GLCanvasInfo {
  canvas: any;
  context: WebGL2RenderingContext | WebGLRenderingContext;
  kind: 'webgl2' | 'webgl';
}

/**
 * 创建离屏 WebGL 画布。按顺序尝试 tt.createOffscreenCanvas 与后续的 tt.createCanvas（离屏）。
 */
export function createOffscreenGLCanvas(pixelWidth: number, pixelHeight: number): GLCanvasInfo | null {
  const ttApi = getTT();
  const factories: (() => any)[] = [];
  if (isTT()) {
    if (ttApi?.createOffscreenCanvas) factories.push(() => ttApi.createOffscreenCanvas());
    if (ttApi?.createCanvas) factories.push(() => ttApi.createCanvas());
  }
  if (typeof document !== 'undefined' && document.createElement) {
    factories.push(() => document.createElement('canvas'));
  }

  const attrs: WebGLContextAttributes = {
    alpha: false,
    depth: true,
    stencil: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  };

  let webgl1Canvas: any = null;
  let webgl1Ctx: WebGLRenderingContext | null = null;

  for (const make of factories) {
    let canvas: any;
    try {
      canvas = decorateCanvas(make());
      if (!canvas) continue;
      canvas.width = Math.max(1, Math.floor(pixelWidth));
      canvas.height = Math.max(1, Math.floor(pixelHeight));
      if (canvas.style) {
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
      }
      const gl2 = canvas.getContext('webgl2', attrs);
      if (gl2) return { canvas, context: gl2 as WebGL2RenderingContext, kind: 'webgl2' };
      const gl1 = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
      if (gl1 && !webgl1Ctx) {
        webgl1Canvas = canvas;
        webgl1Ctx = gl1 as WebGLRenderingContext;
      }
    } catch (err) {
      console.warn('[平台] 创建 WebGL 画布失败，尝试下一种来源', err);
    }
  }

  if (webgl1Ctx) return { canvas: webgl1Canvas, context: webgl1Ctx, kind: 'webgl' };
  return null;
}

/** 将离屏 WebGL 画布合成到主 2D 画布（带可选屏幕震动偏移） */
export function presentGL(glCanvas: any, shakeX = 0, shakeY = 0) {
  const ctx = getMainContext();
  const { width, height, dpr } = viewport;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (shakeX !== 0 || shakeY !== 0) {
    ctx.fillStyle = '#14141a';
    ctx.fillRect(0, 0, width, height);
  }
  try {
    ctx.drawImage(glCanvas, shakeX, shakeY, width, height);
  } catch (err) {
    console.error('[平台] WebGL 合成失败', err);
  }
}

/** 清空主画布（大厅等纯 2D 界面使用） */
export function clearMainScreen(fill = '#14141a') {
  const ctx = getMainContext();
  const { width, height, dpr } = viewport;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, width, height);
}

export function getStorage(key: string): string | null {
  const ttApi = getTT();
  try {
    if (isTT() && ttApi?.getStorageSync) {
      const v = ttApi.getStorageSync(key);
      if (v === undefined || v === null || v === '') return null;
      return typeof v === 'string' ? v : JSON.stringify(v);
    }
  } catch {
    // ignore
  }
  const g = globalThis as any;
  try {
    return g.localStorage?.getItem?.(key) ?? null;
  } catch {
    return null;
  }
}

export function setStorage(key: string, value: string) {
  const ttApi = getTT();
  try {
    if (isTT() && ttApi?.setStorageSync) {
      ttApi.setStorageSync(key, value);
      return;
    }
  } catch {
    // ignore
  }
  try {
    (globalThis as any).localStorage?.setItem?.(key, value);
  } catch {
    // ignore
  }
}

export function getLaunchQuery(): Record<string, string> {
  const ttApi = getTT();
  try {
    if (isTT() && ttApi?.getLaunchOptionsSync) {
      const options = ttApi.getLaunchOptionsSync();
      if (options?.query) return options.query as Record<string, string>;
    }
  } catch {
    // ignore
  }
  return {};
}

export function onAppShow(cb: () => void) {
  const ttApi = getTT();
  try {
    if (isTT() && ttApi?.onShow) ttApi.onShow(cb);
  } catch {
    // ignore
  }
}

export function onAppHide(cb: () => void) {
  const ttApi = getTT();
  try {
    if (isTT() && ttApi?.onHide) ttApi.onHide(cb);
  } catch {
    // ignore
  }
}

export function onResize(cb: () => void) {
  resizeListeners.push(cb);
  const ttApi = getTT();
  try {
    if (isTT() && ttApi?.onWindowResize && resizeListeners.length === 1) {
      ttApi.onWindowResize(() => {
        refreshViewport();
      });
    }
  } catch {
    // ignore
  }
}

export function now(): number {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

export function requestFrame(cb: () => void): number {
  return (globalThis as any).requestAnimationFrame(cb);
}

export function cancelFrame(id: number) {
  (globalThis as any).cancelAnimationFrame?.(id);
}
