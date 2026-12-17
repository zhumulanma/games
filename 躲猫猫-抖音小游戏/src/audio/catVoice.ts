import { sfx } from './sfx';
import { playInnerAudio, readAudioFile, type InnerAudioHandle } from '../platform/audio';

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

const PACKS: Record<'sd', PackDef> = {
  sd: {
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
  },
};

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * 猫叫声管理器：
 * - 优先播放真实录音，WebAudio 不可用时改用 InnerAudioContext 播放本地录音；
 * - 加载/播放失败时自动回退到程序化合成音。
 */
class CatVoice {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private purrSrc: AudioBufferSourceNode | null = null;
  private purrGain: GainNode | null = null;
  private purrInner: InnerAudioHandle | null = null;

  /** 在用户手势之后调用，提前解码首个音源包 */
  preload() {
    if (!sfx.context) return;
    for (const file of this.filesOf('sd')) void this.loadBuffer(file);
  }

  meow(aggression = 0) {
    const fallback = () => sfx.meow(1, aggression);
    const sample = pick(PACKS.sd.meows);
    const rate = 0.97 + Math.random() * 0.09 - aggression * 0.06;
    this.playSample(sample, 0.34 + Math.random() * 0.05, rate, fallback);
  }

  /** 困倦打哈欠：用较低音调与较慢语速播放，失败时回退合成音 */
  yawn() {
    const fallback = () => sfx.meow(0.82, 0.08);
    const sample = pick(PACKS.sd.meows);
    this.playSample(sample, 0.22, 0.78, fallback);
  }

  /** 发现猎物时的短促颤音 */
  trill() {
    const fallback = () => sfx.trill();
    this.playSample(pick(PACKS.sd.chirps), 0.24, 1.04 + Math.random() * 0.06, fallback);
  }

  /** 玩耍时的撒娇短叫 */
  chirp() {
    const fallback = () => sfx.chirp();
    this.playSample(pick(PACKS.sd.chirps), 0.22, 1.08 + Math.random() * 0.08, fallback);
  }

  growl() {
    const fallback = () => sfx.growl();
    this.playSample(pick(PACKS.sd.growls), 0.32, 0.92 + Math.random() * 0.08, fallback);
  }

  hiss() {
    const fallback = () => sfx.hiss();
    this.playSample(pick(PACKS.sd.hisses), 0.3, 0.96 + Math.random() * 0.08, fallback);
  }

  /** 远处发现玩家时的不祥嚎叫 */
  yowl() {
    const fallback = () => sfx.meow(0.85, 0.5);
    const sample = PACKS.sd.yowls && pick(PACKS.sd.yowls);
    if (!sample) {
      fallback();
      return;
    }
    this.playSample(sample, 0.26, 0.95 + Math.random() * 0.05, fallback);
  }

  /** 扑空后的懊恼叫声 */
  pain() {
    const fallback = () => sfx.meow(1.15, 0.6);
    const sample = PACKS.sd.pains && pick(PACKS.sd.pains);
    if (!sample) {
      fallback();
      return;
    }
    this.playSample(sample, 0.28, 1.0, fallback);
  }

  /** 落地声 */
  landing() {
    const sample = PACKS.sd.landings && pick(PACKS.sd.landings);
    if (!sample) return;
    this.playSample(sample, 0.3, 0.95 + Math.random() * 0.1, () => {});
  }

  /** 玩毛线球时的铃铛 */
  toy() {
    const sample = PACKS.sd.toys && pick(PACKS.sd.toys);
    if (!sample) {
      sfx.bat();
      return;
    }
    this.playSample(sample, 0.24, 0.98 + Math.random() * 0.06, () => sfx.bat());
  }

  bat() {
    sfx.bat();
  }

  purrStart() {
    if (this.purrSrc || this.purrInner) return;
    const ctx = sfx.context;
    const out = sfx.output;
    const purrFile = PACKS.sd.purr!.file;
    if (!ctx || !out) {
      const handle = playInnerAudio(purrFile, {
        volume: 0.16,
        loop: true,
        onFail: () => sfx.purrStart(),
      });
      this.purrInner = handle;
      if (!handle) sfx.purrStart();
      return;
    }
    const buf = this.buffers.get(purrFile);
    if (!buf) {
      void this.loadBuffer(purrFile);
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
    if (this.purrInner) {
      this.purrInner.stop();
      this.purrInner = null;
    }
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

  private filesOf(packId: 'sd'): string[] {
    const pack = PACKS[packId];
    const files = new Set<string>();
    const lists: Sample[][] = [pack.meows, pack.chirps, pack.growls, pack.hisses];
    for (const extra of [pack.yowls, pack.pains, pack.landings, pack.toys]) {
      if (extra) lists.push(extra);
    }
    for (const list of lists) {
      for (const s of list) files.add(s.file);
    }
    if (pack.purr) files.add(pack.purr.file);
    return [...files];
  }

  private loadBuffer(file: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(file);
    if (cached) return Promise.resolve(cached);
    const pending = this.loading.get(file);
    if (pending) return pending;
    const ctx = sfx.context;
    if (!ctx) return Promise.resolve(null);
    const promise = readAudioFile(file)
      .then((data) => {
        if (!data) throw new Error('读取音频失败');
        return ctx.decodeAudioData(data);
      })
      .then((buf) => {
        this.buffers.set(file, buf);
        if (this.buffers.size === 1) console.log('[猫叫] 音频资源读取并解码成功:', file);
        return buf;
      })
      .catch((err) => {
        console.warn('[猫叫] 音频加载失败，将回退合成音:', file, err);
        return null;
      })
      .finally(() => {
        this.loading.delete(file);
      });
    this.loading.set(file, promise);
    return promise;
  }

  /** 播放样本；当前环境无 WebAudio 或资源未就绪/失败时回退到 fallback（合成音） */
  private playSample(sample: Sample, gain: number, rate: number, fallback: () => void) {
    if (!sfx.context) {
      const handle = playInnerAudio(sample.file, { volume: gain, rate, onFail: fallback });
      if (!handle) fallback();
      return;
    }
    const buf = this.buffers.get(sample.file);
    if (!buf) {
      void this.loadBuffer(sample.file);
      fallback();
      return;
    }
    this.startBuffer(buf, gain, rate, sample.clip);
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
