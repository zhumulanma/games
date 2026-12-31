export interface SaveState {
  viewed: string[];
  spots: string[];
  tasks: string[];
  exps: string[];
  sound: boolean;
  visited: boolean;
}

const SAVE_KEY = 'css_tour_v1';

function defaultState(): SaveState {
  return { viewed: [], spots: [], tasks: [], exps: [], sound: true, visited: false };
}

export function loadState(): SaveState {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultState();
    const obj = JSON.parse(raw);
    const viewed: string[] = Array.isArray(obj && obj.viewed)
      ? obj.viewed.filter((x: unknown) => typeof x === 'string')
      : [];
    const spots: string[] = Array.isArray(obj && obj.spots)
      ? obj.spots.filter((x: unknown) => typeof x === 'string')
      : [];
    const tasks: string[] = Array.isArray(obj && obj.tasks)
      ? obj.tasks.filter((x: unknown) => typeof x === 'string')
      : [];
    const exps: string[] = Array.isArray(obj && obj.exps)
      ? obj.exps.filter((x: unknown) => typeof x === 'string')
      : [];
    return {
      viewed,
      spots,
      tasks,
      exps,
      sound: !(obj && obj.sound === false),
      visited: !!(obj && obj.visited === true)
    };
  } catch (e) {
    return defaultState();
  }
}

export function saveState(state: SaveState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch (e) {
    // 存储不可用时静默忽略
  }
}

export type SoundKind = 'click' | 'open' | 'close' | 'whoosh' | 'success' | 'dock';

export class AudioEngine {
  enabled = true;
  private ctx: AudioContext | null = null;

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    try {
      if (!this.ctx) {
        const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
        const AC = w.AudioContext || w.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch (e) {
      return null;
    }
  }

  unlock(): void {
    this.ensure();
  }

  private tone(
    ctx: AudioContext,
    freq: number,
    start: number,
    duration: number,
    type: OscillatorType,
    gain: number,
    freqEnd?: number
  ): void {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (freqEnd) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + duration);
      }
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(gain, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.03);
    } catch (e) {
      // 忽略音频节点创建失败
    }
  }

  play(kind: SoundKind): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    if (kind === 'click') {
      this.tone(ctx, 660, t, 0.07, 'sine', 0.05, 880);
    } else if (kind === 'open') {
      this.tone(ctx, 520, t, 0.12, 'sine', 0.055, 780);
    } else if (kind === 'close') {
      this.tone(ctx, 560, t, 0.1, 'sine', 0.045, 400);
    } else if (kind === 'whoosh') {
      this.tone(ctx, 180, t, 0.42, 'triangle', 0.05, 70);
      this.tone(ctx, 420, t, 0.3, 'sine', 0.02, 180);
    } else if (kind === 'dock') {
      this.tone(ctx, 110, t, 0.22, 'sine', 0.09, 60);
      this.tone(ctx, 520, t + 0.04, 0.08, 'square', 0.02, 400);
    } else if (kind === 'success') {
      this.tone(ctx, 523.25, t, 0.16, 'sine', 0.05);
      this.tone(ctx, 659.25, t + 0.12, 0.16, 'sine', 0.05);
      this.tone(ctx, 783.99, t + 0.24, 0.26, 'sine', 0.055);
    }
  }
}

function getTT(): any {
  const w = window as any;
  return w.tt;
}

export function isDouyinHost(): boolean {
  if (getTT()) return true;
  const ua = typeof navigator !== 'undefined' && navigator && navigator.userAgent ? navigator.userAgent : '';
  return /aweme|douyin|bytedancewebview|ttwebview|toutiaomicroapp/i.test(ua);
}

export function canUseApi(apiName: string): boolean {
  const tt = getTT();
  if (!tt || typeof tt[apiName] !== 'function') return false;
  if (typeof tt.canIUse === 'function') {
    try {
      if (tt.canIUse(apiName) === false) return false;
    } catch (e) {
      // 忽略异常，按函数存在性处理
    }
  }
  return true;
}

export interface OpenCallbacks {
  onSuccess(msg: string): void;
  onTip(msg: string): void;
  onLegacy(): void;
}

function fallbackUnavailable(cb: OpenCallbacks): void {
  if (isDouyinHost()) cb.onLegacy();
  else cb.onTip('请在抖音客户端中打开体验');
}

function parseQuery(raw: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  try {
    if (typeof raw === 'object') {
      for (const k of Object.keys(raw)) {
        out[k] = String(raw[k]);
      }
      return out;
    }
    const clean = String(raw).replace(/^\?/, '');
    const parts = clean.split('&');
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      const eq = parts[i].indexOf('=');
      if (eq === -1) out[decodeURIComponent(parts[i])] = '';
      else out[decodeURIComponent(parts[i].slice(0, eq))] = decodeURIComponent(parts[i].slice(eq + 1));
    }
  } catch (e) {
    return {};
  }
  return out;
}

let followKnown = false;

export function initPlatform(
  onFavoriteConfirmed: () => void,
  onTip: (msg: string) => void,
  onLaunchShare: () => void
): void {
  const tt = getTT();

  if (canUseApi('onFavoriteStateChange')) {
    try {
      tt.onFavoriteStateChange((res: any) => {
        if (res && res.isFavorited === false) return;
        onFavoriteConfirmed();
      });
    } catch (e) {
      // 忽略监听注册失败
    }
  }

  if (canUseApi('onShareAppMessage')) {
    try {
      tt.onShareAppMessage(() => {
        const payload: any = {
          query: 'from=share',
          success: () => {},
          fail: () => {}
        };
        return payload;
      });
    } catch (e) {
      // 忽略监听注册失败
    }
  }

  if (canUseApi('checkFollowAwemeState')) {
    try {
      tt.checkFollowAwemeState({
        success: (res: any) => {
          if (res && res.hasFollowed === true) followKnown = true;
        },
        fail: () => {}
      });
    } catch (e) {
      // 忽略预查失败
    }
  }

  let launchHandled = false;
  const handleQuery = (raw: any): void => {
    if (!raw || launchHandled) return;
    const q = parseQuery(raw);
    if (q.from === 'share') {
      launchHandled = true;
      onLaunchShare();
    }
  };

  if (canUseApi('getLaunchOptionsSync')) {
    try {
      const opt = tt.getLaunchOptionsSync();
      handleQuery(opt && opt.query);
    } catch (e) {
      // 忽略启动参数读取失败
    }
  }
  if (canUseApi('onShow')) {
    try {
      tt.onShow((res: any) => {
        if (res && res.query) handleQuery(res.query);
      });
    } catch (e) {
      // 忽略前后台监听失败
    }
  }
  void onTip;
}

export function triggerFavorite(cb: OpenCallbacks): void {
  if (!canUseApi('showFavoriteGuide')) {
    fallbackUnavailable(cb);
    return;
  }
  const tt = getTT();
  try {
    tt.showFavoriteGuide({
      type: 'bar',
      position: 'bottom',
      success: (res: any) => {
        if (res && res.isFavorited === true) cb.onSuccess('收藏成功，感谢支持');
        else cb.onTip('点击底部提示完成收藏即可');
      },
      fail: (err: any) => {
        const code = err && (err.errNo || err.errorCode);
        const msg = String((err && err.errMsg) || '');
        if (code === 21000) cb.onLegacy();
        else if (code === 10301) {
          if (/login|session/i.test(msg)) cb.onTip('请先登录抖音后再试试');
          else cb.onLegacy();
        } else cb.onTip('暂时未能拉起收藏引导，请稍后重试');
      }
    });
  } catch (e) {
    cb.onTip('暂时未能拉起收藏引导，请稍后重试');
  }
}

export function triggerFollow(cb: OpenCallbacks): void {
  if (followKnown) {
    cb.onSuccess('已经关注过了，感谢支持');
    return;
  }
  if (!canUseApi('openAwemeUserProfile')) {
    fallbackUnavailable(cb);
    return;
  }
  const tt = getTT();
  try {
    tt.openAwemeUserProfile({
      success: (res: any) => {
        if (res && res.hasFollowed === true) {
          followKnown = true;
          cb.onSuccess('关注成功，感谢支持');
        } else {
          cb.onTip('在主页点击关注后返回即可');
        }
      },
      fail: (err: any) => {
        const code = err && (err.errNo || err.errorCode);
        if (code === 21100) cb.onTip('请先登录抖音后再关注');
        else if (code === 21102) cb.onSuccess('关注成功，感谢支持');
        else if (code === 10301 || code === 10101) cb.onLegacy();
        else cb.onTip('暂时未能打开主页，请稍后重试');
      }
    });
  } catch (e) {
    cb.onTip('暂时未能打开主页，请稍后重试');
  }
}

export function triggerShare(queryStr: string, cb: OpenCallbacks): void {
  if (!canUseApi('shareAppMessage')) {
    fallbackUnavailable(cb);
    return;
  }
  const tt = getTT();
  try {
    tt.shareAppMessage({
      query: queryStr || 'from=share',
      success: () => {
        cb.onSuccess('分享成功');
      },
      fail: (err: any) => {
        const code = err && (err.errNo || err.errorCode);
        const msg = String((err && err.errMsg) || '');
        if (code === 10502 || /cancel/i.test(msg)) cb.onTip('已取消分享');
        else if (code === 10301 || code === 21111) cb.onLegacy();
        else if (code === 10103) cb.onTip('网络不太稳定，请稍后重试');
        else if (code === 21102) cb.onTip('请再轻点一次分享按钮');
        else cb.onTip('暂时未能拉起分享，请稍后重试');
      }
    });
  } catch (e) {
    cb.onTip('暂时未能拉起分享，请稍后重试');
  }
}
