type SampleKey = 'hookCastWater' | 'hookCastFloor' | 'hookReel' | 'hammerImpact' | 'bossLaugh';

/**
 * 音效引擎（WebAudio）
 * 环境音与大部分反馈音由合成器生成，甩钩/收线使用外部 MP3 采样。
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambience: { source: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private heartbeatTimer = 0;
  private enabled = true;
  private samples = new Map<SampleKey, AudioBuffer>();
  private loading = new Set<SampleKey>();
  private reel: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  /** 必须在用户手势后调用 */
  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);

    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;

    this.loadSample('hookCastWater', 'audio/hook-cast-water.mp3');
    this.loadSample('hookCastFloor', 'audio/hook-cast-floor.mp3');
    this.loadSample('hookReel', 'audio/hook-reel-gear.mp3');
    this.loadSample('hammerImpact', 'audio/heavy-heavy-blow-on-the-blade-of-the-sword.mp3');
    this.loadSample('bossLaugh', 'audio/the-witch-turned-into-a-mouse-and-now-she-laughs.mp3');
  }

  private async loadSample(key: SampleKey, file: string): Promise<void> {
    if (!this.ctx || this.samples.has(key) || this.loading.has(key)) return;
    this.loading.add(key);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}${file}`);
      if (!res.ok) throw new Error(`音频加载失败: ${file}`);
      const data = await res.arrayBuffer();
      this.samples.set(key, await this.ctx.decodeAudioData(data));
    } catch {
      // 采样加载失败时保留合成音效兜底
    } finally {
      this.loading.delete(key);
    }
  }

  private playSample(
    key: SampleKey,
    gain: number,
    loop = false
  ): { source: AudioBufferSourceNode; gain: GainNode } | null {
    const buffer = this.samples.get(key);
    if (!buffer || !this.ready() || !this.enabled || !this.ctx || !this.master) return null;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    source.connect(g);
    g.connect(this.master);
    source.start();
    return { source, gain: g };
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.1);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private ready(): boolean {
    return !!this.ctx && !!this.master;
  }

  /** 单个振荡音 */
  private tone(
    freq: number,
    dur: number,
    type: OscillatorType = 'sine',
    gain = 0.2,
    slideTo?: number,
    delay = 0
  ): void {
    if (!this.ready() || !this.ctx || !this.master) return;
    const t0 = this.now() + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** 噪声爆裂 */
  private noise(dur: number, gain = 0.2, freq = 900, q = 1, type: BiquadFilterType = 'bandpass', delay = 0): void {
    if (!this.ready() || !this.ctx || !this.master || !this.noiseBuffer) return;
    const t0 = this.now() + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t0);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  startAmbience(): void {
    if (!this.ready() || !this.ctx || !this.master || !this.noiseBuffer || this.ambience) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.06;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    this.ambience = { source: src, gain, filter };
    this.tone(48, 6, 'sine', 0.03);
  }

  /** 水下 / 地板上切换环境音 */
  setUnderwater(underwater: boolean): void {
    if (!this.ambience || !this.ctx) return;
    const target = underwater ? 220 : 520;
    this.ambience.filter.frequency.setTargetAtTime(target, this.now(), 0.4);
    this.ambience.gain.gain.setTargetAtTime(underwater ? 0.09 : 0.04, this.now(), 0.4);
  }

  stopAmbience(): void {
    if (!this.ambience) return;
    try {
      this.ambience.source.stop();
    } catch {
      /* noop */
    }
    this.ambience = null;
  }

  /** 心跳：低氧时每帧调用，内部按节流触发 */
  updateHeartbeat(dt: number, oxygenRatio: number, alive: boolean): void {
    if (!alive || oxygenRatio > 0.35) {
      this.heartbeatTimer = 0;
      return;
    }
    this.heartbeatTimer -= dt;
    if (this.heartbeatTimer > 0) return;
    const urgency = 1 - oxygenRatio / 0.35;
    this.heartbeatTimer = 0.95 - urgency * 0.45;
    this.tone(62, 0.12, 'sine', 0.3 + urgency * 0.25);
    this.tone(52, 0.1, 'sine', 0.2, undefined, 0.17);
  }

  uiClick(): void {
    this.tone(660, 0.05, 'square', 0.06, 520);
  }

  lidSwitch(): void {
    this.noise(0.18, 0.3, 1400, 2);
    this.tone(180, 0.12, 'square', 0.12, 90);
    this.tone(120, 0.3, 'triangle', 0.1, 70, 0.06);
  }

  switchRatchet(): void {
    this.noise(0.05, 0.12, 2400, 4);
    this.tone(320, 0.03, 'square', 0.04);
  }

  bubble(): void {
    this.tone(420 + Math.random() * 220, 0.12, 'sine', 0.05, 900);
  }

  hookWindup(): void {
    this.tone(220, 0.8, 'sawtooth', 0.05, 640);
    this.noise(0.7, 0.06, 2200, 6, 'bandpass');
  }

  hookLaunch(): void {
    this.noise(0.12, 0.35, 3200, 2);
    this.tone(880, 0.45, 'triangle', 0.16, 180);
    this.tone(300, 0.3, 'sawtooth', 0.1, 90);
  }

  /** 甩钩入水：钓鱼抛杆（同组免费素材） */
  hookCastWater(): void {
    if (!this.playSample('hookCastWater', 0.9)) this.hookLaunch();
  }

  /** 甩钩打在地板上：钓鱼 drawrod */
  hookCastFloor(): void {
    if (!this.playSample('hookCastFloor', 0.9)) this.hookLaunch();
  }

  /** 收线齿轮声（循环播放，直到收回完成） */
  hookReelStart(): void {
    this.hookReelStop();
    const voice = this.playSample('hookReel', 0.5, true);
    if (voice) this.reel = voice;
    else this.hookRetract();
  }

  hookReelStop(): void {
    if (!this.reel) return;
    try {
      this.reel.source.stop();
    } catch {
      /* noop */
    }
    this.reel.source.disconnect();
    this.reel.gain.disconnect();
    this.reel = null;
  }

  hookRetract(): void {
    this.tone(160, 0.4, 'sawtooth', 0.07, 420);
    this.noise(0.3, 0.08, 1600, 3);
  }

  hammerWindup(): void {
    this.noise(0.55, 0.14, 380, 1.2, 'lowpass');
    this.tone(90, 0.5, 'sawtooth', 0.08, 160);
  }

  /** 大锤砸地 */
  hammerImpact(): void {
    this.playSample('hammerImpact', 1);
  }

  /** 鼠王击败玩家后的笑声 */
  bossLaugh(): void {
    this.playSample('bossLaugh', 0.95);
  }

  bossStep(): void {
    this.tone(48, 0.16, 'sine', 0.16, 30);
    this.noise(0.08, 0.06, 500, 1, 'lowpass');
  }

  eat(): void {
    for (let i = 0; i < 3; i++) {
      this.noise(0.07, 0.16, 700 + i * 220, 2, 'bandpass', i * 0.22);
    }
  }

  stun(): void {
    this.tone(460, 0.3, 'square', 0.08, 220);
    this.tone(340, 0.4, 'triangle', 0.06, 160, 0.08);
  }

  eliminated(): void {
    this.tone(180, 0.9, 'sawtooth', 0.18, 60);
    this.tone(90, 1.2, 'sine', 0.2, 40);
  }

  rescued(): void {
    this.tone(520, 0.12, 'sine', 0.1);
    this.tone(720, 0.18, 'sine', 0.1, undefined, 0.1);
  }

  gateAlarm(): void {
    for (let i = 0; i < 4; i++) {
      this.tone(760, 0.22, 'square', 0.1, 500, i * 0.36);
    }
  }

  phaseChange(): void {
    this.tone(110, 0.6, 'sawtooth', 0.18, 70);
    this.noise(0.5, 0.2, 400, 1, 'lowpass');
  }

  extractSuccess(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 'sine', 0.14, undefined, i * 0.11));
  }
}
