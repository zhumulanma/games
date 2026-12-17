/**
 * 小游戏音频桥：
 * - 若运行环境提供 WebAudio（tt.createWebAudioContext 或全局 AudioContext），程序化音效与动态音乐可完整运行；
 * - 音频文件优先用文件系统读取后 decodeAudioData；
 * - 若没有 WebAudio，则用 tt.createInnerAudioContext 播放本地录音，失败时由调用方回退合成音。
 */

import { getTT, isTT } from './shim';

let cachedCtx: AudioContext | null = null;
let ctxProbed = false;
let audioMode = 'none';
let innerAudioLogged = false;

export function createAudioContext(): AudioContext | null {
  if (ctxProbed) return cachedCtx;
  ctxProbed = true;
  const g = globalThis as any;
  const ttApi = getTT();
  try {
    if (isTT() && typeof ttApi?.createWebAudioContext === 'function') {
      cachedCtx = ttApi.createWebAudioContext();
    } else if (isTT() && typeof ttApi?.getAudioContext === 'function') {
      cachedCtx = ttApi.getAudioContext();
    } else if (typeof g.AudioContext === 'function') {
      cachedCtx = new g.AudioContext();
    } else if (typeof g.webkitAudioContext === 'function') {
      cachedCtx = new g.webkitAudioContext();
    }
  } catch (err) {
    console.warn('[音频] 创建 WebAudio 上下文失败', err);
    cachedCtx = null;
  }
  // 真机上的 WebAudio 实现可能不完整（如缺少 createBiquadFilter），
  // 不满足完整合成能力时直接退回 InnerAudioContext 播放本地录音，避免启动崩溃
  if (cachedCtx && !hasFullWebAudio(cachedCtx)) {
    console.warn('[音频] WebAudio 实现不完整，改用 InnerAudioContext 播放本地录音');
    cachedCtx = null;
  }
  audioMode = cachedCtx ? 'web-audio' : 'inner-audio';
  console.log('[音频] WebAudio 可用:', !!cachedCtx, '模式:', audioMode);
  return cachedCtx;
}

/** 检查上下文是否具备程序化音效与动态音乐所需的完整 WebAudio 能力 */
function hasFullWebAudio(ctx: any): boolean {
  const methods = [
    'createGain',
    'createOscillator',
    'createBiquadFilter',
    'createBuffer',
    'createBufferSource',
    'decodeAudioData',
  ];
  if (!methods.every((name) => typeof ctx?.[name] === 'function')) return false;
  return typeof ctx.currentTime === 'number' && typeof ctx.sampleRate === 'number' && !!ctx.destination;
}

export function getAudioMode(): string {
  return audioMode;
}

/** 读取代码包内的音频文件为 ArrayBuffer */
export function readAudioFile(file: string): Promise<ArrayBuffer | null> {
  const path = `audio/cat/${file}`;
  const ttApi = getTT();
  try {
    const fs = ttApi?.getFileSystemManager?.();
    if (fs) {
      if (typeof fs.readFileSync === 'function') {
        try {
          const data = fs.readFileSync(path);
          const buffer = toArrayBuffer(data);
          if (buffer) return Promise.resolve(buffer);
        } catch {
          // 继续尝试异步读取
        }
      }
      if (typeof fs.readFile === 'function') {
        return new Promise((resolve) => {
          try {
            fs.readFile({
              filePath: path,
              success: (res: any) => resolve(toArrayBuffer(res?.data)),
              fail: () => resolve(null),
            });
          } catch {
            resolve(null);
          }
        });
      }
    }
  } catch (err) {
    console.warn('[音频] 文件系统读取失败', file, err);
  }
  return Promise.resolve(null);
}

function toArrayBuffer(data: any): ArrayBuffer | null {
  if (!data) return null;
  if (data instanceof ArrayBuffer) return data;
  if (typeof ArrayBuffer !== 'undefined' && data.buffer instanceof ArrayBuffer) {
    return data.buffer.slice(data.byteOffset || 0, (data.byteOffset || 0) + (data.byteLength || data.buffer.byteLength));
  }
  return null;
}

export interface InnerAudioOptions {
  volume?: number;
  rate?: number;
  loop?: boolean;
  onFail?: () => void;
}

export interface InnerAudioHandle {
  stop(): void;
}

/** 用 InnerAudioContext 播放包内录音（WebAudio 不可用时的兜底） */
export function playInnerAudio(file: string, options: InnerAudioOptions = {}): InnerAudioHandle | null {
  const ttApi = getTT();
  if (!isTT() || typeof ttApi?.createInnerAudioContext !== 'function') return null;
  try {
    const ctx = ttApi.createInnerAudioContext();
    const path = `audio/cat/${file}`;
    if (!innerAudioLogged) {
      innerAudioLogged = true;
      console.log('[音频] 使用 InnerAudioContext 播放本地音源:', path);
    }
    ctx.src = path;
    try {
      ctx.volume = Math.max(0, Math.min(1, options.volume ?? 0.34));
    } catch {
      // ignore
    }
    if (options.rate && options.rate !== 1) {
      try {
        ctx.playbackRate = options.rate;
      } catch {
        // ignore
      }
    }
    if (options.loop) {
      try {
        ctx.loop = true;
      } catch {
        // ignore
      }
    }
    let failed = false;
    const handleFail = (err?: unknown) => {
      if (failed) return;
      failed = true;
      console.warn('[音频] InnerAudio 播放失败，回退合成音:', file, err);
      try {
        ctx.destroy?.();
      } catch {
        // ignore
      }
      options.onFail?.();
    };
    try {
      ctx.onError?.(handleFail);
    } catch {
      // ignore
    }
    try {
      ctx.onEnded?.(() => {
        try {
          ctx.destroy?.();
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
    ctx.play();
    return {
      stop() {
        try {
          ctx.stop?.();
          ctx.destroy?.();
        } catch {
          // ignore
        }
      },
    };
  } catch (err) {
    console.warn('[音频] InnerAudioContext 播放失败', file, err);
    options.onFail?.();
    return null;
  }
}
