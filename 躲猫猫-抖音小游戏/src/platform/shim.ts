/**
 * 抖音小游戏运行时没有 DOM / window，本模块必须在加载 three.js / rapier 之前执行，
 * 注入最小全局适配。
 */
const g = globalThis as any;
const ttApi = g.tt;

export function isTT(): boolean {
  return typeof ttApi !== 'undefined' && !!ttApi;
}

export function getTT(): any {
  return ttApi;
}

/** 小游戏画布缺少部分浏览器方法，补成 three.js 可接受的最小对象 */
export function decorateCanvas<T>(canvas: T): T {
  const c = canvas as any;
  if (!c) return canvas;
  if (!c.style) c.style = {};
  if (typeof c.addEventListener !== 'function') {
    c.addEventListener = (_type: string, cb: any) => {
      if (_type === 'webglcontextlost' || _type === 'webglcontextrestored' || _type === 'webglcontextcreationerror') {
        c['__ctx_' + _type] = cb;
      }
    };
  }
  if (typeof c.removeEventListener !== 'function') c.removeEventListener = () => {};
  if (typeof c.setAttribute !== 'function') c.setAttribute = () => {};
  return canvas;
}

if (!g.window) g.window = g;
if (!g.self) g.self = g;
if (!g.global) g.global = g;
if (typeof g.addEventListener !== 'function') g.addEventListener = () => {};
if (typeof g.removeEventListener !== 'function') g.removeEventListener = () => {};

if (!g.performance || typeof g.performance.now !== 'function') {
  const startAt = Date.now();
  g.performance = { now: () => Date.now() - startAt };
}

if (typeof g.requestAnimationFrame !== 'function') {
  let nextId = 1;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  g.requestAnimationFrame = (cb: (time: number) => void) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      timers.delete(id);
      cb(g.performance.now());
    }, 16);
    timers.set(id, timer);
    return id;
  };
  g.cancelAnimationFrame = (id: number) => {
    const timer = timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(id);
    }
  };
}

/** 部分小游戏引擎没有 TextDecoder / TextEncoder，wasm-bindgen 需要它们 */
if (typeof g.TextDecoder === 'undefined') {
  class MiniTextDecoder {
    private fatal: boolean;
    constructor(_label?: string, options?: { fatal?: boolean }) {
      this.fatal = !!options?.fatal;
    }
    decode(input?: ArrayBuffer | ArrayBufferView): string {
      if (!input) return '';
      const bytes =
        input instanceof ArrayBuffer
          ? new Uint8Array(input)
          : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      let out = '';
      let i = 0;
      while (i < bytes.length) {
        const b0 = bytes[i++];
        let cp = 0;
        if (b0 < 0x80) {
          cp = b0;
        } else if ((b0 & 0xe0) === 0xc0) {
          const b1 = bytes[i++] ?? 0;
          cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
        } else if ((b0 & 0xf0) === 0xe0) {
          const b1 = bytes[i++] ?? 0;
          const b2 = bytes[i++] ?? 0;
          cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
        } else if ((b0 & 0xf8) === 0xf0) {
          const b1 = bytes[i++] ?? 0;
          const b2 = bytes[i++] ?? 0;
          const b3 = bytes[i++] ?? 0;
          cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
          if (cp > 0x10ffff && this.fatal) throw new Error('Invalid UTF-8');
        } else if (this.fatal) {
          throw new Error('Invalid UTF-8');
        }
        if (cp > 0xffff) {
          cp -= 0x10000;
          out += String.fromCharCode(0xd800 | (cp >> 10), 0xdc00 | (cp & 0x3ff));
        } else {
          out += String.fromCharCode(cp);
        }
      }
      return out;
    }
  }
  g.TextDecoder = MiniTextDecoder;
}

if (typeof g.TextEncoder === 'undefined') {
  class MiniTextEncoder {
    encode(str = ''): Uint8Array {
      const out: number[] = [];
      for (let i = 0; i < str.length; i++) {
        let cp = str.charCodeAt(i);
        if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
          const low = str.charCodeAt(i + 1);
          if (low >= 0xdc00 && low <= 0xdfff) {
            cp = 0x10000 + ((cp - 0xd800) << 10) + (low - 0xdc00);
            i++;
          }
        }
        if (cp < 0x80) out.push(cp);
        else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
        else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      }
      return new Uint8Array(out);
    }
  }
  g.TextEncoder = MiniTextEncoder;
}

if (typeof g.atob === 'undefined') {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  g.atob = (input: string): string => {
    const str = String(input).replace(/[=]+$/, '').replace(/[^A-Za-z0-9+/]/g, '');
    let out = '';
    let buffer = 0;
    let bits = 0;
    for (let i = 0; i < str.length; i++) {
      const v = chars.indexOf(str[i]);
      if (v < 0) continue;
      buffer = (buffer << 6) | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out += String.fromCharCode((buffer >> bits) & 0xff);
      }
    }
    return out;
  };
}

if (typeof g.btoa === 'undefined') {
  g.btoa = (input: string): string => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let out = '';
    for (let i = 0; i < input.length; i += 3) {
      const a = input.charCodeAt(i) & 0xff;
      const b = i + 1 < input.length ? input.charCodeAt(i + 1) & 0xff : 0;
      const c = i + 2 < input.length ? input.charCodeAt(i + 2) & 0xff : 0;
      out += chars[a >> 2] + chars[((a & 3) << 4) | (b >> 4)];
      out += i + 1 < input.length ? chars[((b & 15) << 2) | (c >> 6)] : '=';
      out += i + 2 < input.length ? chars[c & 63] : '=';
    }
    return out;
  };
}

const storageGet = (key: string): string | null => {
  try {
    if (ttApi?.getStorageSync) {
      const v = ttApi.getStorageSync(key);
      if (v === undefined || v === null || v === '') return null;
      return typeof v === 'string' ? v : JSON.stringify(v);
    }
  } catch {
    // 忽略存储读取失败
  }
  return null;
};

const storageSet = (key: string, value: string) => {
  try {
    ttApi?.setStorageSync?.(key, value);
  } catch {
    // 忽略存储写入失败
  }
};

if (!g.localStorage) {
  g.localStorage = {
    getItem: storageGet,
    setItem: storageSet,
    removeItem: (key: string) => {
      try {
        ttApi?.removeStorageSync?.(key);
      } catch {
        // ignore
      }
    },
  };
}

if (!g.document) {
  g.document = {
    createElement(tag: string) {
      if (tag === 'canvas') {
        if (ttApi?.createCanvas) return decorateCanvas(ttApi.createCanvas());
        return decorateCanvas({ width: 1, height: 1 });
      }
      return { style: {}, appendChild() {}, addEventListener() {}, removeEventListener() {} };
    },
    createElementNS(_ns: string, tag: string) {
      return (g.document as any).createElement(tag);
    },
    getElementById(_id: string) {
      return null;
    },
    querySelector(_sel: string) {
      return null;
    },
    querySelectorAll(_sel: string) {
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
    body: { appendChild() {}, style: {} },
    head: { appendChild() {} },
  };
}
