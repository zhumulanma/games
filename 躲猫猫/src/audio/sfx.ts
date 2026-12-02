/**
 * 程序化 WebAudio 音效，无需外部资源。
 * 首次用户交互时调用 unlock() 解锁。
 */
class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.32;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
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