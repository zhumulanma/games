import type { RoleId } from '../config';
import type { Player } from '../game/player';

export interface RankRow {
  name: string;
  color: string;
  status: string;
  total: number;
  extracted: boolean;
  order: number;
  survival: number;
  rescues: number;
  blocks: number;
  lidShares: number;
  winch: number;
  isLocal: boolean;
}

const PT_HINTS = ['水下会持续消耗氧气', '开启洞盖上浮换气', '被大锤击晕后等待队友拖救'];

export class UI {
  private startScreen = document.getElementById('start-screen')!;
  private endScreen = document.getElementById('end-screen')!;
  private hud = document.getElementById('hud')!;
  private pauseOverlay = document.getElementById('pause-overlay')!;
  private oxygenFill = document.getElementById('oxygen-fill')!;
  private oxygenVal = document.getElementById('oxygen-val')!;
  private staminaFill = document.getElementById('stamina-fill')!;
  private staminaVal = document.getElementById('stamina-val')!;
  private timerEl = document.getElementById('timer')!;
  private phaseLabel = document.getElementById('phase-label')!;
  private phaseProgress = document.getElementById('phase-progress')!;
  private teamList = document.getElementById('team-list')!;
  private bossState = document.getElementById('boss-state')!;
  private promptEl = document.getElementById('prompt')!;
  private promptText = document.getElementById('prompt-text')!;
  private promptFill = document.getElementById('prompt-fill')!;
  private toasts = document.getElementById('toasts')!;
  private extractBanner = document.getElementById('extract-banner')!;
  private extractCount = document.getElementById('extract-count')!;
  private spectateEl = document.getElementById('spectate')!;
  private spectateName = document.getElementById('spectate-name')!;
  private warningEl = document.getElementById('warning-banner')!;
  private underwaterTint = document.getElementById('underwater-tint')!;
  private vignette = document.getElementById('vignette')!;
  private endTitle = document.getElementById('end-title')!;
  private endSub = document.getElementById('end-sub')!;
  private rankTable = document.getElementById('rank-table')!;
  private loading = document.getElementById('loading')!;
  private roleTag = document.getElementById('role-tag');
  private skillRow = document.getElementById('skill-row');
  private skillName = document.getElementById('skill-name');
  private skillCd = document.getElementById('skill-cd');
  private skillDesc = document.getElementById('skill-desc');

  private selectedRole: RoleId = 'diver';
  private selectedDifficulty = 1;

  private lastTeamKey = '';
  private lastPrompt = '';
  private lastWarning = '';
  private soundOn = true;

  onStart?: (durationIndex: number, difficultyIndex: number) => void;
  onRestart?: () => void;
  onMenu?: () => void;
  onResumeClick?: () => void;
  onSoundToggle?: (on: boolean) => void;

  constructor() {
    document.querySelectorAll<HTMLButtonElement>('[data-duration]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.duration ?? '0');
        this.onStart?.(idx, this.selectedDifficulty);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedRole = (btn.dataset.role as RoleId) ?? 'diver';
        document.querySelectorAll('[data-role]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-difficulty]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedDifficulty = Number(btn.dataset.difficulty ?? '1');
        document.querySelectorAll('[data-difficulty]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
    document.getElementById('restart-btn')?.addEventListener('click', () => this.onRestart?.());
    document.getElementById('menu-btn')?.addEventListener('click', () => this.onMenu?.());
    document.getElementById('sound-btn')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      this.soundOn = !this.soundOn;
      btn.textContent = this.soundOn ? '音效：开' : '音效：关';
      this.onSoundToggle?.(this.soundOn);
    });
    const pausePanel = this.pauseOverlay.querySelector('.panel');
    pausePanel?.addEventListener('click', () => this.onResumeClick?.());
    document.getElementById('sound-btn-end')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      this.soundOn = !this.soundOn;
      btn.textContent = this.soundOn ? '音效：开' : '音效：关';
      this.onSoundToggle?.(this.soundOn);
    });
    // 随机提示
    const tip = document.getElementById('start-tip');
    if (tip) tip.textContent = PT_HINTS[Math.floor(Math.random() * PT_HINTS.length)];
  }

  getSelectedRole(): RoleId {
    return this.selectedRole;
  }

  setRoleTag(text: string): void {
    if (this.roleTag) this.roleTag.textContent = text;
  }

  hideLoading(): void {
    this.loading.classList.add('hidden');
  }

  showStart(): void {
    this.startScreen.classList.remove('hidden');
    this.endScreen.classList.add('hidden');
    this.hud.classList.add('hidden');
    this.pauseOverlay.classList.add('hidden');
  }

  hideStart(): void {
    this.startScreen.classList.add('hidden');
  }

  showHud(): void {
    this.hud.classList.remove('hidden');
    this.endScreen.classList.add('hidden');
    this.pauseOverlay.classList.add('hidden');
    this.lastTeamKey = '';
    this.lastPrompt = '';
  }

  setPaused(paused: boolean): void {
    this.pauseOverlay.classList.toggle('hidden', !paused);
  }

  updateVitals(oxygen: number, stamina: number): void {
    const o = Math.max(0, Math.min(100, oxygen));
    const s = Math.max(0, Math.min(100, stamina));
    this.oxygenFill.style.width = `${o}%`;
    this.oxygenVal.textContent = Math.ceil(o).toString();
    this.staminaFill.style.width = `${s}%`;
    this.staminaVal.textContent = Math.ceil(s).toString();
    this.oxygenFill.classList.toggle('low', o < 25);
    this.staminaFill.classList.toggle('low', s < 34);
    const lowRatio = o < 35 ? (35 - o) / 35 : 0;
    this.vignette.style.opacity = (lowRatio * 0.85).toFixed(2);
  }

  updateSkill(name: string, cooldown: number, active: boolean, desc = ''): void {
    if (!this.skillRow || !this.skillName || !this.skillCd) return;
    const ready = cooldown <= 0;
    this.skillRow.classList.toggle('active', active);
    this.skillRow.classList.toggle('cooling', !ready && !active);
    this.skillRow.classList.toggle('ready', ready && !active);
    this.skillName.textContent = name;
    this.skillCd.textContent = active ? '使用中' : ready ? '就绪' : `${Math.ceil(cooldown)}s`;
    if (this.skillDesc) this.skillDesc.textContent = desc;
  }

  updateTimer(text: string, phaseName: string, ratio: number): void {
    this.timerEl.textContent = text;
    this.phaseLabel.textContent = phaseName;
    this.phaseProgress.style.width = `${Math.min(100, ratio * 100)}%`;
    this.timerEl.classList.toggle('urgent', ratio > 0.7);
  }

  updateTeam(players: Player[], localId: number): void {
    const key = players
      .map((p) => {
        const s = p.state;
        const mode = s.mode === 'eliminated' ? 'X' : s.mode === 'extracted' ? 'V' : s.mode;
        return `${s.id}:${mode}:${Math.ceil(s.oxygen)}:${Math.ceil(s.stamina)}:${s.stunTimer > 0 ? Math.ceil(s.stunTimer) : ''}`;
      })
      .join('|');
    if (key === this.lastTeamKey) return;
    this.lastTeamKey = key;

    this.teamList.innerHTML = players
      .map((p) => {
        const s = p.state;
        const isLocal = s.id === localId;
        let status = '水下';
        let cls = 'water';
        if (s.mode === 'floor') {
          status = '地板';
          cls = 'floor';
        } else if (s.mode === 'climb') {
          status = '攀爬';
          cls = 'climb';
        } else if (s.mode === 'hooked') {
          status = '被鱼钩拖拽';
          cls = 'stunned';
        } else if (s.mode === 'stunned') {
          status = `击晕 ${Math.ceil(s.stunTimer)}s`;
          cls = 'stunned';
        } else if (s.mode === 'knocked') {
          status = `撞倒 ${Math.ceil(s.stunTimer)}s`;
          cls = 'stunned';
        } else if (s.mode === 'eliminated') {
          status = s.elimination === 'drown' ? '溺水淘汰' : '击晕死亡';
          cls = 'dead';
        } else if (s.mode === 'extracted') {
          status = s.score.extractOrder > 0 ? `已撤离 #${s.score.extractOrder}` : '已撤离';
          cls = 'extracted';
        }
        if (s.action === 'eat') {
          status = '进食中';
          cls = 'floor';
        }
        const color = `#${s.color.toString(16).padStart(6, '0')}`;
        return `<li class="${cls}${isLocal ? ' local' : ''}">
          <i style="background:${color}"></i>
          <span class="nm">${s.name}${isLocal ? '（你）' : ''}</span>
          <span class="st">${status}</span>
          <span class="ox">O₂ ${Math.ceil(s.oxygen)}</span>
        </li>`;
      })
      .join('');
  }

  updateBossState(label: string, danger: boolean): void {
    this.bossState.textContent = label;
    this.bossState.classList.toggle('danger', danger);
    const warn = danger ? `${label}` : '';
    if (warn !== this.lastWarning) {
      this.lastWarning = warn;
      this.warningEl.textContent = danger ? `⚠ 鼠王${label}` : '';
      this.warningEl.classList.toggle('hidden', !danger);
    }
  }

  setPrompt(text: string | null, progress: number | null = null): void {
    const key = text ?? '';
    if (key !== this.lastPrompt) {
      this.lastPrompt = key;
      this.promptText.textContent = key;
      this.promptEl.classList.toggle('hidden', !text);
    }
    this.promptEl.classList.toggle('hold', progress !== null);
    if (progress !== null) {
      this.promptFill.style.width = `${Math.min(100, Math.max(0, progress * 100))}%`;
    }
  }

  setUnderwater(underwater: boolean): void {
    this.underwaterTint.classList.toggle('active', underwater);
  }

  setExtraction(countdown: number | null): void {
    if (countdown === null) {
      this.extractBanner.classList.add('hidden');
      return;
    }
    this.extractBanner.classList.remove('hidden');
    this.extractCount.textContent = Math.max(0, Math.ceil(countdown)).toString();
  }

  setSpectate(name: string | null): void {
    if (name) {
      this.spectateEl.classList.remove('hidden');
      this.spectateName.textContent = name;
    } else {
      this.spectateEl.classList.add('hidden');
    }
  }

  toast(text: string, kind: 'info' | 'danger' | 'success' | 'warn' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 5) this.toasts.firstElementChild?.remove();
    setTimeout(() => {
      el.classList.add('fade');
      setTimeout(() => el.remove(), 400);
    }, 2600);
  }

  clearToasts(): void {
    this.toasts.innerHTML = '';
  }

  showEnd(title: string, subtitle: string, rows: RankRow[]): void {
    this.hud.classList.add('hidden');
    this.endScreen.classList.remove('hidden');
    this.endTitle.textContent = title;
    this.endTitle.className = rows.some((r) => r.isLocal && r.extracted) ? 'win' : 'lose';
    this.endSub.textContent = subtitle;
    this.rankTable.innerHTML = `
      <div class="rank-head">
        <span>名次</span><span>玩家</span><span>结果</span><span>总分</span><span>协作/生存</span>
      </div>
      ${rows
        .map((r, i) => {
          const medal = ['①', '②', '③', '④', '⑤', '⑥'][i] ?? `${i + 1}`;
          const detail = [
            r.rescues > 0 ? `救援 ${r.rescues / 25} 次` : '',
            r.blocks > 0 ? '挡钩牺牲' : '',
            r.lidShares > 0 ? `开盖共享 ${r.lidShares / 5}` : '',
            r.winch > 0 ? '绞盘贡献' : '',
            `生存 ${Math.floor(r.survival)}s`,
            r.extracted ? `撤离第 ${r.order} 位` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          return `<div class="rank-row${r.isLocal ? ' local' : ''}">
            <span class="medal">${medal}</span>
            <span class="who"><i style="background:${r.color}"></i>${r.name}${r.isLocal ? '（你）' : ''}</span>
            <span class="status ${r.extracted ? 'ok' : 'bad'}">${r.status}</span>
            <span class="score">${r.total}</span>
            <span class="detail">${detail}</span>
          </div>`;
        })
        .join('')}
    `;
  }
}
