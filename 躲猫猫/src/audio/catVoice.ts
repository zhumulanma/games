import { sfx } from './sfx';

export type CatVoicePack = 'sd' | 'real-a' | 'real-b' | 'kitten' | 'synth';

export const VOICE_PACKS: { id: CatVoicePack; name: string; desc: string }[] = [
  { id: 'sd', name: '真实录音 · 猫屋（推荐）', desc: 'SoundDino：喵叫、哈气、落地、嚎叫、呼噜、玩具' },
  { id: 'real-a', name: '真实录音 · 猫 A', desc: '成年猫，干净明亮的叫声' },
  { id: 'real-b', name: '真实录音 · 猫 B', desc: '成年猫，低沉慵懒的叫声' },
  { id: 'kitten', name: '真实录音 · 小猫', desc: '短促高频的撒娇声' },
  { id: 'synth', name: '合成音', desc: '程序化生成的电子猫叫' },
];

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

const PACKS: Record<Exclude<CatVoicePack, 'synth'>, PackDef> = {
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
  'real-a': {
    meows: [
      { file: 'cat_1890.ogg' },
      { file: 'cat_1891.ogg' },
      { file: 'cat_1892.ogg' },
      { file: 'cat_1894.ogg' },
    ],
    chirps: [{ file: 'cat_494.ogg' }, { file: 'cat_1473.ogg' }, { file: 'cat_1477.ogg' }],
    growls: [{ file: 'cat_1881.ogg' }, { file: 'cat_1882.ogg' }],
    hisses: [],
    purr: { file: 'cat_436.ogg' },
  },
  'real-b': {
    meows: [
      { file: 'cat_1897.ogg' },
      { file: 'cat_1899.ogg' },
      { file: 'cat_1901.ogg' },
      { file: 'cat_1902.ogg' },
    ],
    chirps: [{ file: 'cat_1472.ogg' }, { file: 'cat_1474.ogg' }, { file: 'cat_1477.ogg' }],
    growls: [{ file: 'cat_1883.ogg' }, { file: 'cat_1884.ogg' }],
    hisses: [],
    purr: { file: 'cat_436.ogg' },
  },
  kitten: {
    meows: [{ file: 'cat_372.ogg', clip: 1.6 }],
    chirps: [
      { file: 'cat_494.ogg', clip: 1.0 },
      { file: 'cat_1473.ogg', clip: 0.9 },
      { file: 'cat_1474.ogg', clip: 0.9 },
    ],
    growls: [],
    hisses: [],
    purr: { file: 'cat_436.ogg' },
  },
};

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * 猫叫声管理器：优先播放真实录音（SoundDino / BigSoundBank，免费音效），
 * 未加载或音色包不支持时回退到程序化合成音。
 */
class CatVoice {
  private packId: CatVoicePack;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private purrSrc: AudioBufferSourceNode | null = null;
  private purrGain: GainNode | null = null;
  private previewSrc: AudioBufferSourceNode | null = null;

  constructor() {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem('catVoicePack');
    } catch {
      saved = null;
    }
    this.packId = VOICE_PACKS.some((p) => p.id === saved) ? (saved as CatVoicePack) : 'sd';
  }

  getPack(): CatVoicePack {
    return this.packId;
  }

  setPack(id: CatVoicePack) {
    this.packId = id;
    try {
      localStorage.setItem('catVoicePack', id);
    } catch {
      // 隐私模式下忽略存储失败
    }
    this.preload();
  }

  /** 在用户手势之后调用，提前解码当前音色包 */
  preload() {
    if (this.packId === 'synth') return;
    for (const file of this.filesOf(this.packId)) void this.loadBuffer(file);
  }

  /** 试听一个喵叫（保证等待加载完成再播放） */
  async preview() {
    if (this.packId === 'synth') {
      sfx.meow(1, 0.1);
      return;
    }
    const sample = pick(PACKS[this.packId].meows);
    const buf = await this.loadBuffer(sample.file);
    if (!buf) {
      sfx.meow(1, 0.1);
      return;
    }
    this.stopPreview();
    this.previewSrc = this.startBuffer(buf, 0.34, 1.0, sample.clip);
  }

  meow(aggression = 0) {
    if (this.packId === 'synth') {
      sfx.meow(1, aggression);
      return;
    }
    const sample = pick(PACKS[this.packId].meows);
    const rate = 0.97 + Math.random() * 0.09 - aggression * 0.06;
    if (!this.playSample(sample, 0.34 + Math.random() * 0.05, rate)) sfx.meow(1, aggression);
  }

  /** 发现猎物时的短促颤音 */
  trill() {
    if (this.packId === 'synth') {
      sfx.trill();
      return;
    }
    const sample = pick(PACKS[this.packId].chirps);
    if (!this.playSample(sample, 0.24, 1.04 + Math.random() * 0.06)) sfx.trill();
  }

  /** 玩耍时的撒娇短叫 */
  chirp() {
    if (this.packId === 'synth') {
      sfx.chirp();
      return;
    }
    const sample = pick(PACKS[this.packId].chirps);
    if (!this.playSample(sample, 0.22, 1.08 + Math.random() * 0.08)) sfx.chirp();
  }

  growl() {
    if (this.packId === 'synth' || PACKS[this.packId].growls.length === 0) {
      sfx.growl();
      return;
    }
    const sample = pick(PACKS[this.packId].growls);
    if (!this.playSample(sample, 0.32, 0.92 + Math.random() * 0.08)) sfx.growl();
  }

  hiss() {
    if (this.packId === 'synth' || PACKS[this.packId].hisses.length === 0) {
      sfx.hiss();
      return;
    }
    const sample = pick(PACKS[this.packId].hisses);
    if (!this.playSample(sample, 0.3, 0.96 + Math.random() * 0.08)) sfx.hiss();
  }

  /** 远处发现玩家时的不祥嚎叫 */
  yowl() {
    const pack = this.packId === 'synth' ? null : PACKS[this.packId];
    const sample = pack?.yowls && pick(pack.yowls);
    if (!sample || !this.playSample(sample, 0.26, 0.95 + Math.random() * 0.05)) {
      sfx.meow(0.85, 0.5);
    }
  }

  /** 扑空后的懊恼叫声 */
  pain() {
    const pack = this.packId === 'synth' ? null : PACKS[this.packId];
    const sample = pack?.pains && pick(pack.pains);
    if (!sample || !this.playSample(sample, 0.28, 1.0)) sfx.meow(1.15, 0.6);
  }

  /** 落地声 */
  landing() {
    const pack = this.packId === 'synth' ? null : PACKS[this.packId];
    const sample = pack?.landings && pick(pack.landings);
    if (sample) this.playSample(sample, 0.3, 0.95 + Math.random() * 0.1);
  }

  /** 玩毛线球时的铃铛 */
  toy() {
    const pack = this.packId === 'synth' ? null : PACKS[this.packId];
    const sample = pack?.toys && pick(pack.toys);
    if (sample && this.playSample(sample, 0.24, 0.98 + Math.random() * 0.06)) return;
    sfx.bat();
  }

  bat() {
    sfx.bat();
  }

  purrStart() {
    const ctx = sfx.context;
    const out = sfx.output;
    const pack = this.packId === 'synth' ? null : PACKS[this.packId];
    if (!ctx || !out || !pack?.purr || this.purrSrc) {
      sfx.purrStart();
      return;
    }
    const buf = this.buffers.get(pack.purr.file);
    if (!buf) {
      void this.loadBuffer(pack.purr.file);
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

  private filesOf(packId: Exclude<CatVoicePack, 'synth'>): string[] {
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

  private stopPreview() {
    if (!this.previewSrc) return;
    try {
      this.previewSrc.stop();
    } catch {
      // 已结束的源再次停止会抛错，忽略即可
    }
    this.previewSrc = null;
  }
}

export const catVoice = new CatVoice();
