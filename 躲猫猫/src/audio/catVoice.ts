import { sfx } from './sfx';

interface Sample {
  file: string;
  /** 长录音随机截取的最长时间（秒） */
  clip?: number;
}

interface PackDef {
  meows: Sample[];
  chirps: Sample[];
  growls: Sample[];
  hisses: Sample[];
  yowls?: Sample[];
  pains?: Sample[];
  landings?: Sample[];
  toys?: Sample[];
  purr?: Sample;
}

const PACK: PackDef = {
  meows: [
    { file: 'sd_meow1.mp3' },
    { file: 'sd_meow2.mp3' },
    { file: 'sd_meow3.mp3' },
    { file: 'sd_hungry.mp3' },
    { file: 'sd_meows3.mp3', clip: 1.6 },
    { file: 'sd_food.mp3', clip: 2.2 },
  ],
  chirps: [{ file: 'sd_pet.mp3' }, { file: 'sd_meow2.mp3' }, { file: 'sd_unhappy.mp3' }],
  growls: [{ file: 'sd_growl1.mp3' }, { file: 'sd_growl2.mp3' }, { file: 'sd_growl3.mp3' }],
  hisses: [{ file: 'sd_hiss.mp3' }],
  yowls: [{ file: 'sd_yowl.mp3', clip: 3.5 }],
  pains: [{ file: 'sd_pain1.mp3' }, { file: 'sd_pain2.mp3' }],
  landings: [{ file: 'sd_land1.mp3' }, { file: 'sd_land2.mp3' }],
  toys: [{ file: 'sd_toy.mp3' }],
  purr: { file: 'sd_purr.mp3' },
};

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * 猫叫声管理器：只保留「真实录音·猫屋」音源；
 * 未加载或加载/播放失败时自动回退到程序化合成音。
 */
class CatVoice {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private purrSrc: AudioBufferSourceNode | null = null;
  private purrGain: GainNode | null = null;

  /** 在用户手势之后调用，提前解码音源 */
  preload() {
    if (!sfx.context) return;
    for (const file of this.filesOf()) void this.loadBuffer(file);
  }

  meow(aggression = 0) {
    const sample = pick(PACK.meows);
    const rate = 0.97 + Math.random() * 0.09 - aggression * 0.06;
    if (!this.playSample(sample, 0.34 + Math.random() * 0.05, rate)) sfx.meow(1, aggression);
  }

  /** 困倦打哈欠：用较低音调与较慢语速播放，失败时回退合成音 */
  yawn() {
    const sample = pick(PACK.meows);
    if (!this.playSample(sample, 0.22, 0.78)) sfx.meow(0.82, 0.08);
  }

  /** 发现猎物时的短促颤音 */
  trill() {
    const sample = pick(PACK.chirps);
    if (!this.playSample(sample, 0.24, 1.04 + Math.random() * 0.06)) sfx.trill();
  }

  /** 玩耍时的撒娇短叫 */
  chirp() {
    const sample = pick(PACK.chirps);
    if (!this.playSample(sample, 0.22, 1.08 + Math.random() * 0.08)) sfx.chirp();
  }

  growl() {
    const sample = pick(PACK.growls);
    if (!this.playSample(sample, 0.32, 0.92 + Math.random() * 0.08)) sfx.growl();
  }

  hiss() {
    const sample = pick(PACK.hisses);
    if (!this.playSample(sample, 0.3, 0.96 + Math.random() * 0.08)) sfx.hiss();
  }

  /** 远处发现玩家时的不祥嚎叫 */
  yowl() {
    const sample = PACK.yowls && pick(PACK.yowls);
    if (!sample || !this.playSample(sample, 0.26, 0.95 + Math.random() * 0.05)) {
      sfx.meow(0.85, 0.5);
    }
  }

  /** 扑空后的懊恼叫声 */
  pain() {
    const sample = PACK.pains && pick(PACK.pains);
    if (!sample || !this.playSample(sample, 0.28, 1.0)) sfx.meow(1.15, 0.6);
  }

  /** 落地声 */
  landing() {
    const sample = PACK.landings && pick(PACK.landings);
    if (sample) this.playSample(sample, 0.3, 0.95 + Math.random() * 0.1);
  }

  /** 玩毛线球时的铃铛 */
  toy() {
    const sample = PACK.toys && pick(PACK.toys);
    if (sample && this.playSample(sample, 0.24, 0.98 + Math.random() * 0.06)) return;
    sfx.bat();
  }

  bat() {
    sfx.bat();
  }

  purrStart() {
    const ctx = sfx.context;
    const out = sfx.output;
    if (!ctx || !out || !PACK.purr || this.purrSrc) {
      sfx.purrStart();
      return;
    }
    const buf = this.buffers.get(PACK.purr.file);
    if (!buf) {
      void this.loadBuffer(PACK.purr.file);
      sfx.purrStart();
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.16, t0 + 0.4);
    src.connect(gain);
    gain.connect(out);
    src.start(t0);
    this.purrSrc = src;
    this.purrGain = gain;
  }

  purrStop() {
    const ctx = sfx.context;
    if (!this.purrSrc || !this.purrGain || !ctx) {
      sfx.purrStop();
      return;
    }
    const src = this.purrSrc;
    const gain = this.purrGain;
    this.purrSrc = null;
    this.purrGain = null;
    const t0 = ctx.currentTime;
    gain.gain.cancelScheduledValues(t0);
    gain.gain.setValueAtTime(gain.gain.value, t0);
    gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.3);
    src.stop(t0 + 0.34);
  }

  private filesOf(): string[] {
    const files = new Set<string>();
    const lists: Sample[][] = [PACK.meows, PACK.chirps, PACK.growls, PACK.hisses];
    for (const extra of [PACK.yowls, PACK.pains, PACK.landings, PACK.toys]) {
      if (extra) lists.push(extra);
    }
    for (const list of lists) {
      for (const s of list) files.add(s.file);
    }
    if (PACK.purr) files.add(PACK.purr.file);
    return [...files];
  }

  private loadBuffer(file: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(file);
    if (cached) return Promise.resolve(cached);
    const pending = this.loading.get(file);
    if (pending) return pending;
    const ctx = sfx.context;
    if (!ctx) return Promise.resolve(null);
    const promise = fetch(`/audio/cat/${file}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((buf) => {
        this.buffers.set(file, buf);
        return buf;
      })
      .catch(() => null)
      .finally(() => {
        this.loading.delete(file);
      });
    this.loading.set(file, promise);
    return promise;
  }

  private playSample(sample: Sample, gain: number, rate: number): boolean {
    const buf = this.buffers.get(sample.file);
    if (!buf) {
      void this.loadBuffer(sample.file);
      return false;
    }
    this.startBuffer(buf, gain, rate, sample.clip);
    return true;
  }

  private startBuffer(
    buf: AudioBuffer,
    gainValue: number,
    rate: number,
    clip?: number,
  ): AudioBufferSourceNode | null {
    const ctx = sfx.context;
    const out = sfx.output;
    if (!ctx || !out) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = gainValue;
    src.connect(gain);
    gain.connect(out);
    const dur = clip !== undefined ? Math.min(clip, buf.duration) : undefined;
    if (dur !== undefined && buf.duration > dur + 0.2) {
      src.start(0, Math.random() * (buf.duration - dur), dur);
    } else {
      src.start();
    }
    return src;
  }
}

export const catVoice = new CatVoice();
