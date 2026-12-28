import { SKILL_CAST, type SkillType } from '../game/player';
import type { CatView, RoundResult } from '../game/world';
import { SOLO } from '../config.solo';

const SKILLS: SkillType[] = ['tighten', 'relax', 'wind', 'cut'];
const RADAR_RANGE = SOLO.radar.range;
const RADAR_LOGICAL = 102;

export interface EndRow {
  name: string;
  diameter: number;
  you: boolean;
  out: boolean;
}

export class HUD {
  readonly joyBase: HTMLElement;
  readonly joyKnob: HTMLElement;
  readonly skillHeld: Record<SkillType, boolean> = {
    tighten: false,
    relax: false,
    wind: false,
    cut: false,
  };
  /** 快速点击可能发生在两个物理帧之间，排队到下一次模拟 */
  windClicked = false;
  tightenClicked = false;
  cutClicked = false;

  onResetView?: () => void;
  onRestart?: () => void;
  onLobby?: () => void;

  private readonly elDiameter: HTMLElement;
  private readonly elYarn: HTMLElement;
  private readonly elStrands: HTMLElement;
  private readonly elLast: HTMLElement;
  private readonly elSpeed: HTMLElement;
  private readonly elFps: HTMLElement;
  private readonly elTimer: HTMLElement;
  private readonly elExposed: HTMLElement;
  private readonly elToasts: HTMLElement;
  private readonly elEndcard: HTMLElement;
  private readonly elEndTitle: HTMLElement;
  private readonly elEndSubtitle: HTMLElement;
  private readonly elEndList: HTMLElement;
  private readonly elEndActions: HTMLElement;
  private readonly elEndTip: HTMLElement;
  private readonly elWindTarget: HTMLElement;
  private readonly elGrowth: HTMLElement;
  private readonly elGrowthLabel: HTMLElement;
  private readonly elGrowthValue: HTMLElement;
  private readonly elGrowthFill: HTMLElement;
  private readonly elNoise: HTMLElement;
  private readonly elNoiseFill: HTMLElement;
  private readonly elNoiseValue: HTMLElement;
  private readonly elStunnedPill: HTMLElement;
  private readonly elCats: HTMLElement;
  private readonly radarCanvas: HTMLCanvasElement;
  private readonly radarCtx: CanvasRenderingContext2D | null;
  private readonly elHint: HTMLElement;
  private readonly skillEls = {} as Record<SkillType, HTMLElement>;

  private lastStat = 0;
  private lastToastKey = '';
  private lastWindTarget = '';
  private lastCatsKey = '';
  private cats: CatView[] = [];
  private radarX = 0;
  private radarZ = 0;
  private radarYaw = Math.PI;
  private soloMode = false;
  private readonly cleanup: (() => void)[] = [];

  constructor() {
    this.joyBase = document.getElementById('joy-base')!;
    this.joyKnob = document.getElementById('joy-knob')!;
    this.elDiameter = document.getElementById('d-diameter')!;
    this.elYarn = document.getElementById('d-yarn')!;
    this.elStrands = document.getElementById('d-strands')!;
    this.elLast = document.getElementById('d-last')!;
    this.elSpeed = document.getElementById('d-speed')!;
    this.elFps = document.getElementById('d-fps')!;
    this.elTimer = document.getElementById('timer')!;
    this.elExposed = document.getElementById('exposed')!;
    this.elToasts = document.getElementById('toasts')!;
    this.elEndcard = document.getElementById('endcard')!;
    this.elEndTitle = document.getElementById('end-title')!;
    this.elEndSubtitle = document.getElementById('end-subtitle')!;
    this.elEndList = document.getElementById('end-list')!;
    this.elEndActions = document.getElementById('end-actions')!;
    this.elEndTip = document.getElementById('end-tip')!;
    this.elWindTarget = document.getElementById('wind-target')!;
    this.elGrowth = document.getElementById('growth')!;
    this.elGrowthLabel = document.getElementById('growth-label')!;
    this.elGrowthValue = document.getElementById('growth-value')!;
    this.elGrowthFill = document.getElementById('growth-fill')!;
    this.elNoise = document.getElementById('noise')!;
    this.elNoiseFill = document.getElementById('noise-fill')!;
    this.elNoiseValue = document.getElementById('noise-value')!;
    this.elStunnedPill = document.getElementById('stunned-pill')!;
    this.elCats = document.getElementById('cats')!;
    this.radarCanvas = document.getElementById('radar-canvas') as HTMLCanvasElement;
    this.radarCtx = this.radarCanvas.getContext('2d');
    this.elHint = document.getElementById('hint')!;

    // 新开局时重置可能残留的结算层与提示
    this.elEndcard.classList.add('hidden');
    this.elEndTitle.classList.remove('win');
    this.elEndSubtitle.classList.add('hidden');
    this.elEndActions.classList.add('hidden');
    this.elEndTip.classList.remove('hidden');
    this.elExposed.classList.add('hidden');
    this.elToasts.innerHTML = '';
    this.elCats.innerHTML = '';
    this.lastCatsKey = '';
    // 默认隐藏单机专属模块，联机模式保持原规则
    this.elGrowth.classList.add('hidden');
    this.elNoise.classList.add('hidden');
    this.elStunnedPill.classList.add('hidden');
    this.elHint.textContent =
      '左半屏移动 · 右半屏视角 · 「缠绕」可吸毛线、缠人、勾挂点 · 挂点后按住「缩紧」收线、「放松」放线';

    const resetBtn = document.getElementById('radar-reset');
    const onReset = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      this.onResetView?.();
    };
    resetBtn?.addEventListener('click', onReset);
    if (resetBtn) this.cleanup.push(() => resetBtn.removeEventListener('click', onReset));

    const restartBtn = document.getElementById('btn-restart');
    const onRestart = () => this.onRestart?.();
    restartBtn?.addEventListener('click', onRestart);
    if (restartBtn) this.cleanup.push(() => restartBtn.removeEventListener('click', onRestart));

    const lobbyBtn = document.getElementById('btn-lobby');
    const onLobby = () => this.onLobby?.();
    lobbyBtn?.addEventListener('click', onLobby);
    if (lobbyBtn) this.cleanup.push(() => lobbyBtn.removeEventListener('click', onLobby));

    for (const k of SKILLS) {
      const el = document.querySelector<HTMLElement>(`.skill[data-skill="${k}"]`)!;
      this.skillEls[k] = el;
      this.bindSkill(el, k);
    }
  }

  /** 启用成长目标、动静与撞晕计数（单机与联机共用） */
  enableEnhancedHud() {
    this.soloMode = true;
    this.elGrowth.classList.remove('hidden');
    this.elNoise.classList.remove('hidden');
    const label = Number.isInteger(RADAR_RANGE) ? `${RADAR_RANGE}m` : `${RADAR_RANGE.toFixed(1)}m`;
    const radarLabel = document.getElementById('radar-label');
    if (radarLabel) radarLabel.textContent = `雷达 ${label}`;
  }

  /** 单机模式启用成长目标、动静与撞晕计数 */
  enableSoloHud() {
    this.enableEnhancedHud();
    this.elHint.textContent = '左半屏滚动 · 右半屏视角 · 靠近毛线/挂点按住缠绕 · 达标后滚动撞猫';
  }

  private bindSkill(el: HTMLElement, type: SkillType) {
    const press = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.skillHeld[type] = true;
      if (type === 'wind') this.windClicked = true;
      if (type === 'tighten') this.tightenClicked = true;
      if (type === 'cut') this.cutClicked = true;
      el.setPointerCapture?.(e.pointerId);
    };
    const release = () => {
      this.skillHeld[type] = false;
    };
    el.addEventListener('pointerdown', press);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
    this.cleanup.push(() => {
      el.removeEventListener('pointerdown', press);
      el.removeEventListener('pointerup', release);
      el.removeEventListener('pointercancel', release);
      el.removeEventListener('pointerleave', release);
      el.classList.remove('active', 'cooling', 'pressed', 'disabled', 'target-ready');
    });
  }

  dispose() {
    for (const fn of this.cleanup) fn();
    this.cleanup.length = 0;
    this.skillHeld.tighten = false;
    this.skillHeld.relax = false;
    this.skillHeld.wind = false;
    this.skillHeld.cut = false;
  }

  clearClicks() {
    this.windClicked = false;
    this.tightenClicked = false;
    this.cutClicked = false;
  }

  set(diameter: number, yarn: number, speed: number, fps: number, strands: number, lastStrand = 0) {
    const now = performance.now();
    if (now - this.lastStat < 100) return;
    this.lastStat = now;
    this.elDiameter.textContent = `${diameter.toFixed(2)} m`;
    this.elYarn.textContent = `${yarn.toFixed(1)} m`;
    this.elStrands.textContent = `${strands} 根`;
    this.elLast.textContent = `${lastStrand.toFixed(1)} m`;
    this.elSpeed.textContent = `${speed.toFixed(2)} m/s`;
    this.elFps.textContent = `${Math.round(fps)}`;
  }

  /** 联机模式倒计时 */
  setTimer(seconds: number) {
    const t = Math.max(0, Math.ceil(seconds));
    const mm = Math.floor(t / 60);
    const ss = t % 60;
    this.elTimer.textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    this.elTimer.classList.toggle('urgent', t <= 30);
  }

  /** 单机模式正计时 */
  setElapsed(seconds: number) {
    const t = Math.max(0, Math.floor(seconds));
    this.elTimer.textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    this.elTimer.classList.remove('urgent');
  }

  setExposed(v: boolean) {
    this.elExposed.classList.toggle('hidden', !v);
  }

  setSkills(
    casting: { type: SkillType; t: number } | null,
    cds: Record<SkillType, number>,
    cutUsable = true,
    anchorLinked = false,
  ) {
    for (const k of SKILLS) {
      const el = this.skillEls[k];
      const small = el.querySelector('small')!;
      const active = casting?.type === k;
      el.classList.toggle('active', !!active);
      // 未露出线头且未挂点时，「断开」置灰不可用；未挂点时「放松」不可用
      const disabled = (k === 'cut' && !cutUsable) || (k === 'relax' && !anchorLinked);
      el.classList.toggle('disabled', disabled);
      // 挂点时按住「缩紧」/「放松」点亮按钮，提供触摸反馈
      const lit = anchorLinked && (k === 'tighten' || k === 'relax') && this.skillHeld[k];
      el.classList.toggle('pressed', lit);

      if (active && casting) {
        const progress = Math.min(1, casting.t / SKILL_CAST[k]);
        small.textContent = `${Math.round(progress * 100)}%`;
        el.style.setProperty('--progress', `${progress * 360}deg`);
        el.classList.remove('cooling');
      } else if (cds[k] > 0) {
        small.textContent = `${cds[k].toFixed(1)}s`;
        el.style.setProperty('--progress', '0deg');
        el.classList.add('cooling');
      } else {
        small.textContent = '';
        el.style.setProperty('--progress', '0deg');
        el.classList.remove('cooling');
      }
    }
  }

  /** 附近最优先可缠绕目标的交互提示；null 隐藏 */
  setWindTarget(text: string | null) {
    const key = text ?? '';
    if (key === this.lastWindTarget) return;
    this.lastWindTarget = key;
    this.elWindTarget.textContent = text ?? '';
    this.elWindTarget.classList.toggle('hidden', !text);
    this.skillEls.wind.classList.toggle('target-ready', !!text);
  }

  setToasts(list: { text: string; life: number }[]) {
    const key = list.map((t) => t.text).join('|');
    if (key === this.lastToastKey) return;
    this.lastToastKey = key;
    this.elToasts.innerHTML = '';
    for (const t of list) {
      const div = document.createElement('div');
      div.className = 'toast';
      div.textContent = t.text;
      this.elToasts.appendChild(div);
    }
  }

  setGrowth(diameter: number, target: number) {
    const d0 = SOLO.ball.baseDiameter;
    const ratio = Math.max(0, Math.min(1, (diameter - d0) / Math.max(0.01, target - d0)));
    const ready = diameter >= target;
    this.elGrowth.classList.toggle('ready', ready);
    this.elGrowthLabel.textContent = ready ? '可撞晕·猫躲避' : '成长目标';
    this.elGrowthValue.textContent = ready ? `${target.toFixed(2)}m` : `${diameter.toFixed(2)}/${target.toFixed(2)}`;
    this.elGrowthFill.style.width = `${Math.max(4, ratio * 100)}%`;
    this.elGrowthFill.style.background = ready ? '#ffd166' : '#8fd0c8';
  }

  setNoise(ratio: number, radius: number) {
    const k = Math.max(0, Math.min(1, ratio));
    this.elNoiseFill.style.width = `${k > 0.01 ? Math.max(6, k * 100) : 0}%`;
    this.elNoiseFill.style.background = k > 0.62 ? '#ff6b6b' : k > 0.3 ? '#ffd166' : '#8fd0c8';
    this.elNoiseValue.textContent = `${radius.toFixed(1)}m`;
    this.elNoiseValue.classList.toggle('loud', k > 0.62);
  }

  setCats(list: CatView[]) {
    this.cats = list;
    const key = list
      .map((c) => `${c.state}:${c.label}:${Math.ceil(c.stunLeft)}`)
      .join('|');
    if (key !== this.lastCatsKey) {
      this.lastCatsKey = key;
      this.elCats.innerHTML = '';
      list.forEach((cat, i) => {
        const chip = document.createElement('div');
        chip.className = `cat-chip state-${cat.state.toLowerCase()}`;
        const suffix = cat.state === 'STUNNED' && cat.stunLeft > 0 ? ` ${Math.ceil(cat.stunLeft)}s` : '';
        chip.textContent = `猫${i + 1} ${cat.label}${suffix}`;
        this.elCats.appendChild(chip);
      });
    }
    if (this.soloMode) {
      const stunned = list.filter((c) => c.state === 'STUNNED').length;
      this.elStunnedPill.textContent = `已晕 ${stunned}/${list.length}`;
      this.elStunnedPill.classList.toggle('hidden', list.length === 0);
    }
  }

  setRadar(x: number, z: number, yaw: number) {
    this.radarX = x;
    this.radarZ = z;
    this.radarYaw = yaw;
    this.drawRadar();
  }

  private drawRadar() {
    const ctx = this.radarCtx;
    if (!ctx) return;
    const size = RADAR_LOGICAL;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const center = size / 2;
    const radius = size / 2 - 1;
    const scale = radius / RADAR_RANGE;

    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(9, 13, 20, 0.92)';
    ctx.fillRect(0, 0, size, size);

    const toX = (wx: number) => center + (wx - this.radarX) * scale;
    const toZ = (wz: number) => center + (wz - this.radarZ) * scale;
    const W = SOLO.world.width;
    const D = SOLO.world.depth;
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    ctx.fillRect(toX(0), toZ(0), W * scale, D * scale);
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1;
    ctx.strokeRect(toX(0), toZ(0), W * scale, D * scale);

    ctx.beginPath();
    ctx.arc(center, center, radius * 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 玩家视角扇形与白色圆点
    const viewAng = Math.atan2(-Math.cos(this.radarYaw), -Math.sin(this.radarYaw));
    const wedgeLen = radius * 0.52;
    ctx.beginPath();
    ctx.moveTo(center, center);
    ctx.lineTo(center + Math.cos(viewAng - 0.55) * wedgeLen, center + Math.sin(viewAng - 0.55) * wedgeLen);
    ctx.lineTo(center + Math.cos(viewAng + 0.55) * wedgeLen, center + Math.sin(viewAng + 0.55) * wedgeLen);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(center, center, 3.3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.stroke();

    // 进入雷达范围的猫统一显示为红点
    const pulse = Math.abs(Math.sin(performance.now() / 150));
    for (const cat of this.cats) {
      const dx = cat.x - this.radarX;
      const dz = cat.z - this.radarZ;
      if (Math.hypot(dx, dz) > RADAR_RANGE) continue;
      const sx = center + dx * scale;
      const sz = center + dz * scale;
      ctx.beginPath();
      ctx.arc(sx, sz, 4.1 + pulse * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 60, 80, 0.22)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sz, 3.1, 0, Math.PI * 2);
      ctx.fillStyle = '#ff465c';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.stroke();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(center, center, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.26)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** 联机模式结算：名次列表 */
  showEnd(title: string, rows: EndRow[]) {
    this.elEndTitle.textContent = title;
    this.elEndTitle.classList.remove('win');
    this.elEndSubtitle.classList.add('hidden');
    this.elEndActions.classList.add('hidden');
    this.elEndTip.classList.remove('hidden');
    this.elEndList.innerHTML = '';
    rows.forEach((row, i) => {
      const li = document.createElement('li');
      if (row.you) li.classList.add('you');
      if (row.out) li.classList.add('out');

      const left = document.createElement('span');
      left.textContent = `${i + 1}. ${row.name}${row.you ? '（你）' : ''}`;
      const right = document.createElement('span');
      right.textContent = row.out ? '出局' : `${row.diameter.toFixed(2)} m`;

      li.append(left, right);
      this.elEndList.appendChild(li);
    });
    this.elEndcard.classList.remove('hidden');
  }

  /** 单机模式结算：通关/失败与统计 */
  showSoloEnd(res: RoundResult) {
    this.elEndTitle.textContent = res.won ? '通关成功！' : '挑战失败';
    this.elEndTitle.classList.toggle('win', res.won);
    this.elEndSubtitle.textContent = res.won ? '所有猫都被你撞晕了！' : '毛线被猫抢光了';
    this.elEndSubtitle.classList.remove('hidden');
    this.elEndTip.classList.add('hidden');
    this.elEndActions.classList.remove('hidden');

    const t = Math.max(0, Math.floor(res.time));
    const rows: [string, string][] = [
      ['用时', `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`],
      ['收集毛线', `${res.yarnCollected.toFixed(1)} m`],
      ['被猫抓住', `${res.timesCaught} 次`],
      ['撞晕猫', `${res.catsStunned} / ${res.totalCats}`],
    ];
    this.elEndList.innerHTML = '';
    for (const [k, v] of rows) {
      const li = document.createElement('li');
      const left = document.createElement('span');
      left.textContent = k;
      const right = document.createElement('span');
      right.textContent = v;
      li.append(left, right);
      this.elEndList.appendChild(li);
    }
    this.elEndcard.classList.remove('hidden');
  }
}

let shakeTimer: number | null = null;

/** 被抓/重击时的屏幕震动反馈 */
export function screenShake(intensity = 1) {
  const app = document.getElementById('app');
  if (!app) return;
  app.classList.remove('shake');
  void app.offsetWidth;
  app.style.setProperty('--shake-scale', String(intensity));
  app.classList.add('shake');
  if (shakeTimer !== null) window.clearTimeout(shakeTimer);
  shakeTimer = window.setTimeout(() => {
    app.classList.remove('shake');
    shakeTimer = null;
  }, 420);
}
