import { SKILL_CAST, type SkillType } from '../game/player';

const SKILLS: SkillType[] = ['tighten', 'wind', 'cut'];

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
    wind: false,
    cut: false,
  };
  /** 快速点击可能发生在两个物理帧之间，排队到下一次模拟 */
  windClicked = false;
  tightenClicked = false;
  cutClicked = false;
  /** 绊线输入 */
  trapHeld = false;
  trapClicked = false;

  private readonly trapEl: HTMLElement;

  private readonly elDiameter: HTMLElement;
  private readonly elYarn: HTMLElement;
  private readonly elStrands: HTMLElement;
  private readonly elSpeed: HTMLElement;
  private readonly elFps: HTMLElement;
  private readonly elTimer: HTMLElement;
  private readonly elExposed: HTMLElement;
  private readonly elToasts: HTMLElement;
  private readonly elEndcard: HTMLElement;
  private readonly elEndTitle: HTMLElement;
  private readonly elEndList: HTMLElement;
  private readonly skillEls = {} as Record<SkillType, HTMLElement>;

  private lastStat = 0;
  private lastToastKey = '';

  constructor() {
    this.joyBase = document.getElementById('joy-base')!;
    this.joyKnob = document.getElementById('joy-knob')!;
    this.elDiameter = document.getElementById('d-diameter')!;
    this.elYarn = document.getElementById('d-yarn')!;
    this.elStrands = document.getElementById('d-strands')!;
    this.elSpeed = document.getElementById('d-speed')!;
    this.elFps = document.getElementById('d-fps')!;
    this.elTimer = document.getElementById('timer')!;
    this.elExposed = document.getElementById('exposed')!;
    this.elToasts = document.getElementById('toasts')!;
    this.elEndcard = document.getElementById('endcard')!;
    this.elEndTitle = document.getElementById('end-title')!;
    this.elEndList = document.getElementById('end-list')!;

    for (const k of SKILLS) {
      const el = document.querySelector<HTMLElement>(`.skill[data-skill="${k}"]`)!;
      this.skillEls[k] = el;
      this.bindSkill(el, k);
    }

    this.trapEl = document.querySelector<HTMLElement>('.skill[data-skill="trap"]')!;
    this.bindTrap(this.trapEl);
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
  }

  private bindTrap(el: HTMLElement) {
    const press = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.trapHeld = true;
      this.trapClicked = true;
      el.setPointerCapture?.(e.pointerId);
    };
    const release = () => {
      this.trapHeld = false;
    };
    el.addEventListener('pointerdown', press);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
  }

  clearClicks() {
    this.windClicked = false;
    this.tightenClicked = false;
    this.cutClicked = false;
    this.trapClicked = false;
  }

  set(diameter: number, yarn: number, speed: number, fps: number, strands: number) {
    const now = performance.now();
    if (now - this.lastStat < 100) return;
    this.lastStat = now;
    this.elDiameter.textContent = `${diameter.toFixed(2)} m`;
    this.elYarn.textContent = `${yarn.toFixed(1)} m`;
    this.elStrands.textContent = `${strands} 根`;
    this.elSpeed.textContent = `${speed.toFixed(2)} m/s`;
    this.elFps.textContent = `${Math.round(fps)}`;
  }

  setTimer(seconds: number) {
    const t = Math.max(0, Math.ceil(seconds));
    const mm = Math.floor(t / 60);
    const ss = t % 60;
    this.elTimer.textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    this.elTimer.classList.toggle('urgent', t <= 30);
  }

  setExposed(v: boolean) {
    this.elExposed.classList.toggle('hidden', !v);
  }

  setSkills(
    casting: { type: SkillType; t: number } | null,
    cds: Record<SkillType, number>,
    cutUsable = true,
  ) {
    for (const k of SKILLS) {
      const el = this.skillEls[k];
      const small = el.querySelector('small')!;
      const active = casting?.type === k;
      el.classList.toggle('active', !!active);
      // 没有露出线头且未被猫抓住时，「断开」置灰不可用
      el.classList.toggle('disabled', k === 'cut' && !cutUsable);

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

  /** 绊线按钮的冷却显示 */
  setTrapCd(cd: number) {
    const small = this.trapEl.querySelector('small')!;
    if (cd > 0) {
      small.textContent = `${cd.toFixed(1)}s`;
      this.trapEl.classList.add('cooling');
    } else {
      small.textContent = '';
      this.trapEl.classList.remove('cooling');
    }
    this.trapEl.style.setProperty('--progress', '0deg');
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

  showEnd(title: string, rows: EndRow[]) {
    this.elEndTitle.textContent = title;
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
