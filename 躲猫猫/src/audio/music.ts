import { sfx } from './sfx';

/**
 * 程序化紧张氛围乐：低音持续 + 不协和音簇 + 八分音符步进节奏，
 * 节奏密度与速度随猫的距离动态变化。
 */
class TensionMusic {
  private bus: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private clusterGain: GainNode | null = null;
  private stringGain: GainNode | null = null;
  private stringFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private want = false;
  private intensity = 0;
  private target = 0;
  private nextStep = 0;
  private step = 0;
  private bar = 0;

  start() {
    this.want = true;
    try {
      this.ensure();
    } catch (err) {
      this.bus = null;
      console.warn('[音乐] 初始化失败，已跳过', err);
    }
  }

  stop() {
    this.want = false;
    this.target = 0;
    this.intensity = 0;
    this.step = 0;
    this.bar = 0;
    const ctx = sfx.context;
    if (this.bus && ctx) {
      const t0 = ctx.currentTime;
      this.bus.gain.cancelScheduledValues(t0);
      this.bus.gain.setValueAtTime(this.bus.gain.value, t0);
      this.bus.gain.linearRampToValueAtTime(0.0001, t0 + 0.8);
    }
  }

  /**
   * @param tension 0~1，猫越近、越主动，数值越高
   * @param active 比赛是否进行中
   */
  update(dt: number, tension: number, active = true) {
    if (this.want && !this.bus) {
      try {
        this.ensure();
      } catch (err) {
        this.bus = null;
        console.warn('[音乐] 初始化失败，已跳过', err);
      }
    }
    const ctx = sfx.context;
    if (!ctx || !this.bus) return;

    this.target = active ? Math.max(0, Math.min(1, tension)) : 0;
    this.intensity += (this.target - this.intensity) * Math.min(1, dt * 1.3);
    const k = this.intensity;
    const t = ctx.currentTime;

    this.bus.gain.setTargetAtTime(this.want ? 1 : 0.0001, t, 0.15);
    this.droneGain?.gain.setTargetAtTime(0.045 + 0.055 * k, t, 0.2);
    this.clusterGain?.gain.setTargetAtTime(0.03 * k * k, t, 0.2);
    this.stringGain?.gain.setTargetAtTime(0.028 * k * k * k, t, 0.2);
    this.stringFilter?.frequency.setTargetAtTime(420 + 2600 * k, t, 0.25);

    // 步进节奏：猫越近，BPM 与节奏密度越高
    if (this.want && k > 0.04) {
      // 长时间未调度（切后台等）时避免补一大串音符
      if (this.nextStep < t - 0.5) this.nextStep = t + 0.05;
      const bpm = 62 + 76 * k; // 62 → 138
      const stepDur = 60 / bpm / 2;
      while (this.want && t >= this.nextStep) {
        this.playStep(this.step, k, this.nextStep);
        this.step = (this.step + 1) % 8;
        if (this.step === 0) this.bar++;
        this.nextStep += stepDur;
      }
    } else if (!this.want) {
      this.nextStep = t + 0.4;
    }
  }

  private ensure() {
    const ctx = sfx.context;
    const out = sfx.output;
    if (!ctx || !out || this.bus) return;

    const bus = ctx.createGain();
    bus.gain.value = 0.0001;
    const toneLP = ctx.createBiquadFilter();
    toneLP.type = 'lowpass';
    toneLP.frequency.value = 3400;
    bus.connect(toneLP);
    toneLP.connect(out);
    this.bus = bus;

    // 低音持续音
    const drone = ctx.createGain();
    drone.gain.value = 0;
    const droneLP = ctx.createBiquadFilter();
    droneLP.type = 'lowpass';
    droneLP.frequency.value = 260;
    droneLP.Q.value = 2;
    for (const [freq, type] of [
      [55, 'sawtooth'],
      [55.7, 'sawtooth'],
      [110, 'sine'],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.connect(droneLP);
      osc.start();
    }
    droneLP.connect(drone);
    drone.connect(bus);
    this.droneGain = drone;

    // 不协和音簇（小二度 + 增四度），带轻微颤动
    const cluster = ctx.createGain();
    cluster.gain.value = 0;
    const clusterLP = ctx.createBiquadFilter();
    clusterLP.type = 'lowpass';
    clusterLP.frequency.value = 1400;
    for (const freq of [220, 233.08, 311.13]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(clusterLP);
      osc.start();
    }
    const trem = ctx.createOscillator();
    trem.type = 'sine';
    trem.frequency.value = 6.5;
    const tremDepth = ctx.createGain();
    tremDepth.gain.value = 0.012;
    trem.connect(tremDepth);
    tremDepth.connect(cluster.gain);
    trem.start();
    clusterLP.connect(cluster);
    cluster.connect(bus);
    this.clusterGain = cluster;

    // 高音弦：随紧张度打开滤波
    const strings = ctx.createGain();
    strings.gain.value = 0;
    const sFilter = ctx.createBiquadFilter();
    sFilter.type = 'lowpass';
    sFilter.frequency.value = 420;
    sFilter.Q.value = 3;
    for (const freq of [440, 466.16, 220]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.connect(sFilter);
      osc.start();
    }
    sFilter.connect(strings);
    strings.connect(bus);
    this.stringGain = strings;
    this.stringFilter = sFilter;

    const len = Math.floor(ctx.sampleRate * 0.2);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;

    this.nextStep = ctx.currentTime + 0.5;
  }

  /**
   * 每小节 8 个八分音符：
   * 0/4 低鼓（心跳感），2/6 猫步轻响，紧张时奇数拍加碎步，
   * 每两小节在高位补一个五声音阶拨弦，营造“猫在暗处踱步”的氛围。
   */
  private playStep(step: number, k: number, t0: number) {
    if (step === 0) {
      this.thump(t0, 0.2 + 0.16 * k);
    } else if (step === 4) {
      this.thump(t0, 0.1 + 0.1 * k);
    } else if (step === 2 || step === 6) {
      this.paw(t0, 0.022 + 0.03 * k);
    }

    if (k > 0.55 && step % 2 === 1) {
      this.paw(t0, 0.01 + 0.018 * k, 0.026);
    }

    if (step === 6 && this.bar % 2 === 1) {
      const scale = [440, 523.25, 587.33, 659.25, 783.99];
      this.pluck(scale[(this.bar >> 1) % scale.length], t0, 0.02 + 0.025 * k);
    }

    if (k > 0.82 && step === 7) {
      // 猫已贴脸时的上行短音，提示即将扑击
      this.pluck(880, t0, 0.012 + 0.03 * (k - 0.82) * 5);
    }
  }

  /** 柔和低鼓：像心跳又像爪子落地 */
  private thump(t0: number, vol: number) {
    const ctx = sfx.context;
    if (!ctx || !this.bus) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, t0);
    osc.frequency.exponentialRampToValueAtTime(38, t0 + 0.16);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    osc.connect(gain);
    gain.connect(this.bus);
    osc.start(t0);
    osc.stop(t0 + 0.24);
  }

  /** 猫步：极短的沙沙声 */
  private paw(t0: number, vol: number, dur = 0.05) {
    const ctx = sfx.context;
    if (!ctx || !this.bus || !this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 1.4;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 1.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.bus);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  /** 五声音阶拨弦，带一点轻回声 */
  private pluck(freq: number, t0: number, vol: number) {
    const ctx = sfx.context;
    if (!ctx || !this.bus) return;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, t0);
    lp.frequency.exponentialRampToValueAtTime(900, t0 + 0.25);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.bus);
    osc.start(t0);
    osc.stop(t0 + 0.34);

    const echo = ctx.createOscillator();
    echo.type = 'triangle';
    echo.frequency.setValueAtTime(freq, t0 + 0.18);
    const eg = ctx.createGain();
    eg.gain.setValueAtTime(0.0001, t0 + 0.18);
    eg.gain.exponentialRampToValueAtTime(vol * 0.35, t0 + 0.19);
    eg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
    echo.connect(eg);
    eg.connect(this.bus);
    echo.start(t0 + 0.18);
    echo.stop(t0 + 0.52);
  }
}

export const music = new TensionMusic();
