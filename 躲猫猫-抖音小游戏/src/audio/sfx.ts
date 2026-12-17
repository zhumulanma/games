import { createAudioContext } from '../platform/audio';

/**
 * 程序化 WebAudio 音效，无需外部资源。
 * 首次用户交互时调用 unlock() 解锁；若运行环境不支持 WebAudio 则自动降级为静音。
 */
class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private purr: { src: AudioBufferSourceNode; gain: GainNode; lfo: OscillatorNode } | null = null;

  /** 共享音频上下文（背景音乐等模块复用） */
  get context(): AudioContext | null {
    return this.ctx;
  }

  get output(): GainNode | null {
    return this.master;
  }

  unlock() {
    try {
      if (!this.ctx) {
        const ctx = createAudioContext();
        if (!ctx) return;
        const master = ctx.createGain();
        if (!master) {
          this.ctx = ctx;
          return;
        }
        master.gain.value = 0.32;
        master.connect(ctx.destination);
        this.master = master;
        this.ctx = ctx;
      }
      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (err) {
      console.warn('[音频] 解锁 WebAudio 失败', err);
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noiseBurst(
    dur: number,
    vol: number,
    type: BiquadFilterType,
    freq: number,
    delay = 0,
    q = 1,
  ) {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    const t0 = ctx.currentTime + delay;
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  /** 捡到地上的毛线 */
  pickup() {
    this.tone(660, 0.1, 'sine', 0.18, 990);
  }

  /** 从别人身上缠走毛线 */
  steal() {
    this.tone(440, 0.14, 'triangle', 0.2, 780);
    this.tone(660, 0.12, 'sine', 0.12, 880, 0.08);
  }

  /** 缠绕读条完成（无目标） */
  windDone() {
    this.tone(520, 0.12, 'sine', 0.12, 640);
  }

  /** 收紧线头挣脱 */
  tighten() {
    this.tone(280, 0.18, 'square', 0.16, 520);
  }

  /** 断开对方外层毛线 */
  cut() {
    this.tone(980, 0.16, 'sawtooth', 0.16, 180);
    this.tone(1500, 0.08, 'square', 0.1, 700, 0.04);
  }

  /** 被猫抓住 */
  caught() {
    this.tone(300, 0.18, 'square', 0.22, 180);
    this.tone(220, 0.28, 'triangle', 0.18, 110, 0.14);
  }

  /** 猫玩够了离开 */
  release() {
    this.tone(200, 0.12, 'sine', 0.14, 320);
  }

  /** 露出线头警示 */
  warn() {
    this.tone(880, 0.09, 'square', 0.1, 880);
    this.tone(880, 0.09, 'square', 0.1, 880, 0.14);
  }

  /** 猫起跳 */
  catJump() {
    this.tone(260, 0.16, 'triangle', 0.14, 620);
  }

  /** 猫扑击蓄力（低沉预警） */
  pounce() {
    this.tone(150, 0.22, 'sawtooth', 0.14, 90);
  }

  /** 猫叫：pitch 控制音高（>1 更尖），aggression 0~1 让声音更低沉暴躁 */
  meow(pitch = 1, aggression = 0) {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const t0 = ctx.currentTime;
    const base = (500 + Math.random() * 190) * pitch * (1 - aggression * 0.2);
    const dur = 0.34 + Math.random() * 0.14;

    // 声源：锯齿波做基频滑动
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base * 0.9, t0);
    osc.frequency.linearRampToValueAtTime(base * (1.22 - aggression * 0.18), t0 + 0.06);
    osc.frequency.exponentialRampToValueAtTime(base * 0.76, t0 + dur);

    // 轻微颤音，避免电子感
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.value = 22 + Math.random() * 8;
    const vibAmt = ctx.createGain();
    vibAmt.gain.value = base * 0.02;
    vib.connect(vibAmt);
    vibAmt.connect(osc.frequency);

    // 双共振峰模拟猫的“喵”元音
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(600 + Math.random() * 120, t0);
    f1.frequency.linearRampToValueAtTime(820 + Math.random() * 100, t0 + dur * 0.5);
    f1.frequency.linearRampToValueAtTime(520, t0 + dur);
    f1.Q.value = 3.2;
    const f1g = ctx.createGain();
    f1g.gain.value = 1;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.value = 1900 + Math.random() * 500;
    f2.Q.value = 5;
    const f2g = ctx.createGain();
    f2g.gain.value = 0.55;

    const body = ctx.createGain();
    body.gain.setValueAtTime(0.0001, t0);
    body.gain.exponentialRampToValueAtTime(0.2 + aggression * 0.12, t0 + 0.05);
    body.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3800;

    osc.connect(f1);
    f1.connect(f1g);
    f1g.connect(body);
    osc.connect(f2);
    f2.connect(f2g);
    f2g.connect(body);
    body.connect(lp);
    lp.connect(master);

    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
    vib.start(t0);
    vib.stop(t0 + dur + 0.03);
  }

  /** 发现猎物时的短促颤音（mrrp） */
  trill() {
    const base = 520 + Math.random() * 120;
    for (let i = 0; i < 4; i++) {
      this.tone(base * (1 + i * 0.045), 0.055, 'triangle', 0.06, base * (1.25 + i * 0.03), i * 0.055);
    }
  }

  /** 看到猎物时的“咔咔”颤叫 */
  chatter() {
    const n = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      this.tone(1250 - i * 40, 0.035, 'square', 0.05, 620, i * 0.075);
      this.noiseBurst(0.03, 0.03, 'bandpass', 2600, i * 0.075, 2);
    }
  }

  /** 哈气：扑击前的威胁 */
  hiss() {
    this.noiseBurst(0.52, 0.12, 'highpass', 3400, 0, 0.6);
    this.noiseBurst(0.34, 0.07, 'bandpass', 1900, 0.03, 1.2);
    this.tone(90, 0.36, 'sawtooth', 0.05, 70);
  }

  /** 低吼：喉咙颤动的闷响 */
  growl() {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, t0);
    osc.frequency.exponentialRampToValueAtTime(72, t0 + 0.38);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    lp.Q.value = 4;

    const amp = ctx.createGain();
    amp.gain.value = 0.11;
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 28;
    const depth = ctx.createGain();
    depth.gain.value = 0.05;
    lfo.connect(depth);
    depth.connect(amp.gain);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(1, t0 + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);

    osc.connect(lp);
    lp.connect(amp);
    amp.connect(env);
    env.connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.45);
    lfo.start(t0);
    lfo.stop(t0 + 0.45);

    this.noiseBurst(0.3, 0.05, 'lowpass', 700, 0.02, 0.8);
  }

  /** 挥爪破风 */
  swipe() {
    this.noiseBurst(0.14, 0.1, 'bandpass', 1500, 0, 0.9);
  }

  /** 拍打毛线球 */
  bat() {
    this.tone(170 + Math.random() * 40, 0.07, 'sine', 0.08, 95);
    this.noiseBurst(0.05, 0.045, 'bandpass', 950, 0, 1.1);
  }

  /** 玩耍时的咕噜声 */
  chirp() {
    this.tone(880 + Math.random() * 120, 0.07, 'sine', 0.07, 1320);
    this.tone(1240, 0.06, 'sine', 0.05, 980, 0.06);
  }

  /** 玩耍时的呼噜循环 */
  purrStart() {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.purr) return;
    const dur = 1.5;
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * 0.6;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 26;
    const depth = ctx.createGain();
    depth.gain.value = 0.04;
    lfo.connect(depth);
    depth.connect(gain.gain);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(master);

    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(0.07, t0 + 0.25);
    src.start(t0);
    lfo.start(t0);
    this.purr = { src, gain, lfo };
  }

  purrStop() {
    const p = this.purr;
    const ctx = this.ctx;
    if (!p || !ctx) return;
    this.purr = null;
    const t0 = ctx.currentTime;
    p.gain.gain.cancelScheduledValues(t0);
    p.gain.gain.setValueAtTime(p.gain.gain.value, t0);
    p.gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.3);
    p.src.stop(t0 + 0.34);
    p.lfo.stop(t0 + 0.34);
  }

  /** 撞击 */
  impact() {
    this.tone(120, 0.12, 'square', 0.16, 60);
  }

  /** 毛线雨事件预警 */
  yarnRain() {
    this.tone(588, 0.1, 'sine', 0.16, 784);
    this.tone(784, 0.1, 'sine', 0.14, 988, 0.1);
  }

  win() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'sine', 0.16, f, i * 0.12));
  }

  lose() {
    [392, 330, 262].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.16, f, i * 0.14));
  }
}

export const sfx = new Sfx();