import { CONFIG } from '../config';
import { SKILL_CAST, type SkillType } from '../game/player';
import type { CatView, RoundResult } from '../game/world';
import { now, viewport } from '../platform/runtime';
import type { TouchHandler, TouchPoint } from '../platform/touch';
import {
  COLORS,
  FONT_FAMILY,
  clipText,
  drawButton,
  drawText,
  fillRoundRect,
  hitCircle,
  hitRect,
  strokeRoundRect,
  type Rect,
} from './draw';

const SKILLS: SkillType[] = ['tighten', 'relax', 'wind', 'cut'];
const SKILL_LABELS: Record<SkillType, string> = {
  tighten: '缩紧',
  relax: '放松',
  wind: '缠绕',
  cut: '断开',
};

interface SkillButton {
  cx: number;
  cy: number;
  r: number;
}

interface EndLayout {
  card: Rect;
  titleY: number;
  subtitleY: number;
  rowsY: number;
  restart: Rect;
  menu: Rect;
}

/** Canvas 版 HUD：保留四个技能键、线头提示与目标提示，新增成长、噪音、猫状态与单机结算 */
export class HUD implements TouchHandler {
  readonly skillHeld: Record<SkillType, boolean> = {
    tighten: false,
    relax: false,
    wind: false,
    cut: false,
  };
  windClicked = false;
  tightenClicked = false;
  cutClicked = false;

  onRestart?: () => void;
  onLobby?: () => void;
  onResetView?: () => void;

  private stats = { diameter: 0.34, yarn: 6, speed: 0, fps: 60, strands: 6, lastStrand: 1 };
  private timeElapsed = 0;
  private exposed = false;
  private casting: { type: SkillType; t: number } | null = null;
  private cds: Record<SkillType, number> = { tighten: 0, relax: 0, wind: 0, cut: 0 };
  private cutUsable = false;
  private anchorLinked = false;
  private windTarget: string | null = null;
  private toasts: { text: string; life: number }[] = [];
  private cats: CatView[] = [];
  private noiseRatio = 0;
  private noiseRadius = 0;
  private stunDiameter = CONFIG.cat.stun.diameter;
  private endState: RoundResult | null = null;
  private radarX = 0;
  private radarZ = 0;
  private radarYaw = Math.PI;
  private radarRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private viewResetRect: Rect = { x: -9999, y: 0, w: 0, h: 0 };

  private joyActive = false;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyKnobX = 0;
  private joyKnobY = 0;

  private readonly skillTouches = new Map<number, SkillType>();
  private shakeT = 0;
  private readonly shakeDur = 0.42;
  private shakeIntensity = 1;
  private shakeTime = 0;

  constructor() {
    activeHud = this;
  }

  // ---------- 游戏状态输入 ----------

  clearClicks() {
    this.windClicked = false;
    this.tightenClicked = false;
    this.cutClicked = false;
  }

  set(diameter: number, yarn: number, speed: number, fps: number, strands: number, lastStrand = 0) {
    this.stats.diameter = diameter;
    this.stats.yarn = yarn;
    this.stats.speed = speed;
    this.stats.fps = fps;
    this.stats.strands = strands;
    this.stats.lastStrand = lastStrand;
  }

  setElapsed(seconds: number) {
    this.timeElapsed = seconds;
  }

  setExposed(v: boolean) {
    this.exposed = v;
  }

  setSkills(
    casting: { type: SkillType; t: number } | null,
    cds: Record<SkillType, number>,
    cutUsable = false,
    anchorLinked = false,
  ) {
    this.casting = casting;
    this.cds = cds;
    this.cutUsable = cutUsable;
    this.anchorLinked = anchorLinked;
  }

  setWindTarget(text: string | null) {
    this.windTarget = text;
  }

  setToasts(list: { text: string; life: number }[]) {
    this.toasts = list;
  }

  setCats(list: CatView[]) {
    this.cats = list;
  }

  setNoise(ratio: number, radius: number) {
    this.noiseRatio = ratio;
    this.noiseRadius = radius;
  }

  setGrowth(stunDiameter: number) {
    this.stunDiameter = stunDiameter;
  }

  setRadar(x: number, z: number, yaw: number) {
    this.radarX = x;
    this.radarZ = z;
    this.radarYaw = yaw;
  }

  showEnd(res: RoundResult) {
    this.endState = res;
    this.releaseAllSkills();
  }

  reset() {
    this.endState = null;
    this.exposed = false;
    this.casting = null;
    this.windTarget = null;
    this.toasts = [];
    this.cats = [];
    this.noiseRatio = 0;
    this.noiseRadius = 0;
    this.cutUsable = false;
    this.anchorLinked = false;
    this.viewResetRect = { x: -9999, y: 0, w: 0, h: 0 };
    this.cds = { tighten: 0, relax: 0, wind: 0, cut: 0 };
    this.timeElapsed = 0;
    this.shakeT = 0;
    this.releaseAllSkills();
  }

  setJoystick(active: boolean, originX: number, originY: number, knobX: number, knobY: number) {
    this.joyActive = active;
    this.joyOriginX = originX;
    this.joyOriginY = originY;
    this.joyKnobX = knobX;
    this.joyKnobY = knobY;
  }

  update(dt: number) {
    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt);
      this.shakeTime += dt;
    }
  }

  getShakeOffset(): { x: number; y: number } {
    if (this.shakeT <= 0) return { x: 0, y: 0 };
    const k = this.shakeT / this.shakeDur;
    const amp = 9 * this.shakeIntensity * k;
    return { x: Math.sin(this.shakeTime * 70) * amp, y: Math.cos(this.shakeTime * 53) * amp * 0.7 };
  }

  shake(intensity = 1) {
    this.shakeIntensity = intensity;
    this.shakeT = this.shakeDur;
    this.shakeTime = 0;
  }

  // ---------- 触摸：技能键与结算按钮 ----------

  private skillButtons(w = viewport.width, h = viewport.height): Record<SkillType, SkillButton> {
    const landscape = w > h;
    const size = landscape
      ? Math.max(46, Math.min(54, h * 0.14))
      : w <= 560
        ? Math.max(54, Math.min(64, w * 0.165))
        : 72;
    const gap = landscape ? 8 : w <= 560 ? 9 : 10;
    const right = w - Math.max(landscape ? 10 : 12, viewport.safeRight + (landscape ? 8 : 10));
    const bottom = h - Math.max(landscape ? 16 : 22, viewport.safeBottom + (landscape ? 10 : 18));
    const x2 = right - size / 2;
    const x1 = x2 - size - gap;
    const y2 = bottom - size / 2;
    const y1 = y2 - size - gap;
    return {
      tighten: { cx: x1, cy: y1, r: size / 2 },
      relax: { cx: x2, cy: y1, r: size / 2 },
      wind: { cx: x1, cy: y2, r: size / 2 },
      cut: { cx: x2, cy: y2, r: size / 2 },
    };
  }

  private endLayout(): EndLayout {
    const w = viewport.width;
    const h = viewport.height;
    const landscape = w > h;
    const cardW = Math.min(320, w - 36);
    const cardH = landscape ? Math.min(330, h - 20) : 336;
    const cardX = (w - cardW) / 2;
    const cardY = Math.max(landscape ? 10 : viewport.safeTop + 20, (h - cardH) / 2 - (landscape ? 2 : 10));
    const btnW = (cardW - 44 - 10) / 2;
    const btnH = landscape ? 40 : 44;
    const btnY = cardY + cardH - (landscape ? 52 : 62);
    return {
      card: { x: cardX, y: cardY, w: cardW, h: cardH },
      titleY: cardY + (landscape ? 38 : 46),
      subtitleY: cardY + (landscape ? 64 : 78),
      rowsY: cardY + (landscape ? 88 : 108),
      restart: { x: cardX + 22, y: btnY, w: btnW, h: btnH },
      menu: { x: cardX + 22 + btnW + 10, y: btnY, w: btnW, h: btnH },
    };
  }

  private isSkillDisabled(type: SkillType): boolean {
    return (type === 'cut' && !this.cutUsable) || (type === 'relax' && !this.anchorLinked);
  }

  handleTouchStart(t: TouchPoint): boolean {
    if (this.endState) {
      const layout = this.endLayout();
      if (hitRect(layout.restart, t.x, t.y)) {
        this.onRestart?.();
      } else if (hitRect(layout.menu, t.x, t.y)) {
        this.onLobby?.();
      }
      return true;
    }

    if (hitRect(this.viewResetRect, t.x, t.y)) {
      this.onResetView?.();
      return true;
    }

    const buttons = this.skillButtons();
    for (const type of SKILLS) {
      const b = buttons[type];
      if (!hitCircle(b.cx, b.cy, b.r + 6, t.x, t.y)) continue;
      this.skillTouches.set(t.id, type);
      if (!this.isSkillDisabled(type)) {
        this.skillHeld[type] = true;
        if (type === 'wind') this.windClicked = true;
        if (type === 'tighten') this.tightenClicked = true;
        if (type === 'cut') this.cutClicked = true;
      }
      return true;
    }
    return false;
  }

  handleTouchMove(t: TouchPoint) {
    const type = this.skillTouches.get(t.id);
    if (!type) return;
    const b = this.skillButtons()[type];
    if (!hitCircle(b.cx, b.cy, b.r * 1.7, t.x, t.y)) {
      this.skillHeld[type] = false;
      this.skillTouches.delete(t.id);
    }
  }

  handleTouchEnd(t: TouchPoint) {
    const type = this.skillTouches.get(t.id);
    if (!type) return;
    this.skillHeld[type] = false;
    this.skillTouches.delete(t.id);
  }

  private releaseAllSkills() {
    this.skillTouches.clear();
    for (const k of SKILLS) this.skillHeld[k] = false;
  }

  // ---------- 渲染 ----------

  render(ctx: CanvasRenderingContext2D, w: number, h: number) {
    this.drawJoystick(ctx);
    this.drawStats(ctx);
    this.drawGrowth(ctx);
    this.drawNoise(ctx);
    this.drawTimer(ctx, w);
    this.drawRadar(ctx, w);
    this.drawCatChips(ctx, w);
    this.drawExposed(ctx, w);
    this.drawToasts(ctx, w, h);
    this.drawWindTarget(ctx, w, h);
    this.drawSkills(ctx, w, h);
    this.drawHint(ctx, w, h);
    if (this.endState) this.drawEnd(ctx, w, h);
  }

  private panelX(): number {
    return Math.max(10, viewport.safeLeft + 10);
  }

  private isLandscape(): boolean {
    return viewport.width > viewport.height;
  }

  private timerY(): number {
    return this.isLandscape()
      ? Math.max(16, viewport.safeTop + 8)
      : Math.max(24, viewport.safeTop + 22);
  }

  private panelY(): number {
    // 让出顶部时间条与「线头露出」提示条
    return this.isLandscape()
      ? Math.max(this.timerY() + 26, viewport.safeTop + 32)
      : Math.max(58, viewport.safeTop + 58);
  }

  private drawJoystick(ctx: CanvasRenderingContext2D) {
    if (!this.joyActive) return;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(this.joyOriginX, this.joyOriginY, 66, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(this.joyOriginX + this.joyKnobX, this.joyOriginY + this.joyKnobY, 27, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fill();
    ctx.restore();
  }

  private drawStats(ctx: CanvasRenderingContext2D) {
    const x = this.panelX();
    const y = this.panelY();
    const rows: [string, string][] = [
      ['直径', `${this.stats.diameter.toFixed(2)} m`],
      ['毛线', `${this.stats.yarn.toFixed(1)} m`],
      ['速度', `${this.stats.speed.toFixed(2)} m/s`],
      ['根数', `${this.stats.strands} 根`],
      ['末根', `${this.stats.lastStrand.toFixed(1)} m`],
      ['FPS', `${Math.round(this.stats.fps)}`],
    ];
    const width = 136;
    const lineH = 17;
    const height = rows.length * lineH + 16;
    fillRoundRect(ctx, x, y, width, height, 12, COLORS.panel);
    strokeRoundRect(ctx, x, y, width, height, 12, COLORS.panelBorder, 1);
    rows.forEach(([k, v], i) => {
      const cy = y + 8 + lineH * i + lineH / 2;
      drawText(ctx, k, x + 12, cy, { size: 11, color: 'rgba(255,255,255,0.55)' });
      drawText(ctx, v, x + width - 12, cy, { size: 11, weight: '600', align: 'right' });
    });
  }

  private drawGrowth(ctx: CanvasRenderingContext2D) {
    const x = this.panelX();
    const y = this.panelY() + 124;
    const width = 136;
    const height = 44;
    const d0 = CONFIG.ball.baseDiameter;
    const target = this.stunDiameter;
    const ready = this.stats.diameter >= target;
    fillRoundRect(ctx, x, y, width, height, 12, COLORS.panel);
    strokeRoundRect(ctx, x, y, width, height, 12, ready ? 'rgba(255,220,120,0.65)' : COLORS.panelBorder, 1);

    const ratio = Math.max(0, Math.min(1, (this.stats.diameter - d0) / Math.max(0.01, target - d0)));
    drawText(ctx, ready ? '可撞晕·猫躲避' : '成长目标', x + 12, y + 14, {
      size: 11,
      weight: ready ? '700' : 'normal',
      color: ready ? '#ffe6a3' : 'rgba(255,255,255,0.6)',
    });
    drawText(ctx, ready ? `${target.toFixed(2)}m` : `${this.stats.diameter.toFixed(2)}/${target.toFixed(2)}`, x + width - 12, y + 14, {
      size: 10,
      align: 'right',
      color: ready ? '#ffe6a3' : 'rgba(255,255,255,0.7)',
    });
    const barX = x + 12;
    const barY = y + 25;
    const barW = width - 24;
    const barH = 8;
    fillRoundRect(ctx, barX, barY, barW, barH, 4, 'rgba(255,255,255,0.1)');
    fillRoundRect(ctx, barX, barY, Math.max(4, barW * ratio), barH, 4, ready ? '#ffd166' : '#8fd0c8');
  }

  private drawNoise(ctx: CanvasRenderingContext2D) {
    const x = this.panelX();
    const y = this.panelY() + 174;
    const width = 136;
    const height = 32;
    fillRoundRect(ctx, x, y, width, height, 12, COLORS.panel);
    strokeRoundRect(ctx, x, y, width, height, 12, COLORS.panelBorder, 1);
    drawText(ctx, '动静', x + 12, y + height / 2, { size: 11, color: 'rgba(255,255,255,0.55)' });
    const barX = x + 44;
    const barY = y + 10;
    const barW = 48;
    const barH = 12;
    const k = Math.max(0, Math.min(1, this.noiseRatio));
    fillRoundRect(ctx, barX, barY, barW, barH, 6, 'rgba(255,255,255,0.1)');
    if (k > 0.01) {
      fillRoundRect(ctx, barX, barY, Math.max(6, barW * k), barH, 6, k > 0.62 ? '#ff6b6b' : k > 0.3 ? '#ffd166' : '#8fd0c8');
    }
    drawText(ctx, `${this.noiseRadius.toFixed(1)}m`, x + width - 10, y + height / 2, {
      size: 10,
      align: 'right',
      color: k > 0.62 ? '#ffb3c0' : 'rgba(255,255,255,0.7)',
    });
  }

  private drawTimer(ctx: CanvasRenderingContext2D, w: number) {
    const t = Math.max(0, Math.floor(this.timeElapsed));
    const mm = String(Math.floor(t / 60)).padStart(2, '0');
    const ss = String(t % 60).padStart(2, '0');
    const y = this.timerY();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 10;
    drawText(ctx, `用时 ${mm}:${ss}`, w / 2, y, {
      size: 20,
      weight: '700',
      align: 'center',
      color: COLORS.ink,
    });
    ctx.restore();

    const stunned = this.cats.filter((c) => c.state === 'STUNNED').length;
    const pillW = 68;
    // 放左上角，避开右上角的小程序胶囊按钮
    const px = this.panelX();
    fillRoundRect(ctx, px, y - 12, pillW, 24, 12, 'rgba(18,18,24,0.62)');
    strokeRoundRect(ctx, px, y - 12, pillW, 24, 12, 'rgba(255,220,120,0.35)', 1);
    drawText(ctx, `已晕 ${stunned}/${this.cats.length}`, px + pillW / 2, y + 0.5, {
      size: 11,
      weight: '600',
      align: 'center',
      color: '#ffe6a3',
    });
  }

  private drawRadar(ctx: CanvasRenderingContext2D, w: number) {
    const rw = 102;
    const pad = 5;
    const headerH = 14;
    const inner = rw - pad * 2;
    const h = pad + headerH + inner + pad;
    let x = w - Math.max(10, viewport.safeRight + 10) - rw;
    const y = this.panelY();
    // 横屏右上角胶囊按钮会压在雷达上，若纵向重叠则把雷达向左让开
    if (viewport.menuLeft > 0 && y < viewport.menuBottom + 6 && y + h > viewport.menuTop - 6) {
      x = Math.min(x, viewport.menuLeft - 8 - rw);
    }
    this.radarRect = { x, y, w: rw, h };

    fillRoundRect(ctx, x, y, rw, h, 10, COLORS.panel);
    strokeRoundRect(ctx, x, y, rw, h, 10, COLORS.panelBorder, 1);
    const range = CONFIG.radar.range;
    const rangeLabel = Number.isInteger(range) ? `${range}m` : `${range.toFixed(1)}m`;
    drawText(ctx, `雷达 ${rangeLabel}`, x + pad + 2, y + 9, {
      size: 9.5,
      color: 'rgba(255,255,255,0.55)',
    });

    this.viewResetRect = { x: x + rw - pad - 40, y: y + 2, w: 40, h: 15 };
    fillRoundRect(ctx, this.viewResetRect.x, this.viewResetRect.y, 40, 15, 7, 'rgba(255,255,255,0.1)');
    strokeRoundRect(ctx, this.viewResetRect.x, this.viewResetRect.y, 40, 15, 7, 'rgba(255,255,255,0.16)', 1);
    drawText(ctx, '回正', this.viewResetRect.x + 20, y + 9.5, {
      size: 9.5,
      align: 'center',
      color: '#ffe6a3',
    });

    const ix = x + pad;
    const iy = y + pad + headerH;
    const centerX = ix + inner / 2;
    const centerY = iy + inner / 2;
    const radius = inner / 2;
    const scale = radius / range;

    // 以玩家为中心的局部雷达：只显示探测半径内的区域和猫
    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(9, 13, 20, 0.92)';
    ctx.fillRect(ix, iy, inner, inner);

    const toX = (wx: number) => centerX + (wx - this.radarX) * scale;
    const toZ = (wz: number) => centerY + (wz - this.radarZ) * scale;
    const W = CONFIG.world.width;
    const D = CONFIG.world.depth;
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    ctx.fillRect(toX(0), toZ(0), W * scale, D * scale);
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1;
    ctx.strokeRect(toX(0), toZ(0), W * scale, D * scale);

    ctx.beginPath();
    ctx.arc(centerX, centerY, radius * 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 玩家视角扇形与白色圆点
    const viewAng = Math.atan2(-Math.cos(this.radarYaw), -Math.sin(this.radarYaw));
    const wedgeLen = radius * 0.52;
    ctx.beginPath();
    ctx.moveTo(centerX, centerY);
    ctx.lineTo(centerX + Math.cos(viewAng - 0.55) * wedgeLen, centerY + Math.sin(viewAng - 0.55) * wedgeLen);
    ctx.lineTo(centerX + Math.cos(viewAng + 0.55) * wedgeLen, centerY + Math.sin(viewAng + 0.55) * wedgeLen);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(centerX, centerY, 3.3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.stroke();

    // 进入雷达范围的猫统一显示为红点（后画，贴到玩家身上也可见）
    const pulse = Math.abs(Math.sin(now() / 150));
    for (const cat of this.cats) {
      const dx = cat.x - this.radarX;
      const dz = cat.z - this.radarZ;
      if (Math.hypot(dx, dz) > range) continue;
      const sx = centerX + dx * scale;
      const sz = centerY + dz * scale;
      ctx.beginPath();
      ctx.arc(sx, sz, 4.1 + pulse * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 60, 80, 0.22)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sz, 3.1, 0, Math.PI * 2);
      ctx.fillStyle = '#ff465c';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.stroke();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.26)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private drawCatChips(ctx: CanvasRenderingContext2D, w: number) {
    if (this.cats.length === 0) return;
    const landscape = this.isLandscape();
    const chipW = landscape ? 108 : 112;
    const gap = landscape ? 3 : 5;
    const chipH = landscape ? 22 : 24;
    const x = w - Math.max(10, viewport.safeRight + 10) - chipW;
    const startY = this.radarRect.h > 0 ? this.radarRect.y + this.radarRect.h + 3 : this.panelY();
    this.cats.forEach((cat, i) => {
      const y = startY + i * (chipH + gap);
      let bg = 'rgba(255,255,255,0.06)';
      let border = 'rgba(255,255,255,0.12)';
      let color = COLORS.muted;
      if (cat.state === 'STUNNED') {
        bg = 'rgba(255,209,102,0.22)';
        border = 'rgba(255,220,120,0.85)';
        color = '#ffe6a3';
      } else if (cat.state === 'SLEEP') {
        bg = 'rgba(140,150,255,0.16)';
        border = 'rgba(170,180,255,0.42)';
        color = '#d7dcff';
      } else if (cat.state === 'CHASE' || cat.state === 'POUNCE') {
        bg = 'rgba(255,80,90,0.2)';
        border = 'rgba(255,120,130,0.65)';
        color = '#ffc7cc';
      } else if (cat.state === 'INVESTIGATE' || cat.state === 'GO_SLEEP') {
        bg = 'rgba(255,170,80,0.15)';
        border = 'rgba(255,190,110,0.45)';
        color = '#ffe0b8';
      } else if (cat.state === 'DODGE') {
        bg = 'rgba(111,227,193,0.16)';
        border = 'rgba(130,240,210,0.55)';
        color = '#c3fff0';
      }
      fillRoundRect(ctx, x, y, chipW, chipH, 11, bg);
      strokeRoundRect(ctx, x, y, chipW, chipH, 11, border, 1);
      const suffix =
        cat.state === 'STUNNED' && cat.stunLeft > 0 ? ` ${Math.ceil(cat.stunLeft)}s` : '';
      const flex = cat.state === 'INVESTIGATE' ? '调查' : cat.label;
      const text = clipText(ctx, `猫${i + 1} ${flex}${suffix}`, chipW - 14, `10.5px ${FONT_FAMILY}`);
      drawText(ctx, text, x + chipW / 2, y + chipH / 2 + 0.5, {
        size: 10.5,
        weight: '600',
        align: 'center',
        color,
      });
    });
  }

  private drawExposed(ctx: CanvasRenderingContext2D, w: number) {
    if (!this.exposed) return;
    const y = this.timerY() + 23;
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(now() / 450));
    const text = '线头露出：被猫抓住时损失更多，可用缩紧收回';
    ctx.save();
    ctx.font = `600 11px ${FONT_FAMILY}`;
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(w - 28, tw + 24);
    fillRoundRect(ctx, w / 2 - pillW / 2, y - 11, pillW, 22, 11, `rgba(255, 51, 85, ${0.16 + 0.1 * pulse})`);
    strokeRoundRect(ctx, w / 2 - pillW / 2, y - 11, pillW, 22, 11, `rgba(255, 51, 85, ${0.5 + 0.3 * pulse})`, 1);
    drawText(ctx, clipText(ctx, text, pillW - 16, `600 11px ${FONT_FAMILY}`), w / 2, y, {
      size: 11,
      weight: '600',
      align: 'center',
      color: '#ffb3c0',
    });
    ctx.restore();
  }

  private drawToasts(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const visible = this.toasts.filter((x) => x.life > 0);
    if (visible.length === 0) return;
    let y = Math.max(this.panelY() + (this.isLandscape() ? 196 : 220), h * 0.3);
    for (const toast of visible) {
      const alpha = Math.min(1, toast.life / 0.35);
      const font = `12px ${FONT_FAMILY}`;
      const text = clipText(ctx, toast.text, w * 0.78, font);
      ctx.save();
      ctx.fillStyle = `rgba(10, 10, 14, ${0.62 * alpha})`;
      ctx.font = font;
      const tw = ctx.measureText(text).width;
      const pillW = tw + 28;
      fillRoundRect(ctx, w / 2 - pillW / 2, y - 13, pillW, 26, 13, `rgba(10, 10, 14, ${0.62 * alpha})`);
      strokeRoundRect(ctx, w / 2 - pillW / 2, y - 13, pillW, 26, 13, `rgba(255, 255, 255, ${0.1 * alpha})`, 1);
      drawText(ctx, text, w / 2, y + 0.5, { size: 12, align: 'center', color: `rgba(255,255,255,${0.86 * alpha})` });
      ctx.restore();
      y += 32;
    }
  }

  private drawWindTarget(ctx: CanvasRenderingContext2D, w: number, h: number) {
    if (!this.windTarget) return;
    const landscape = this.isLandscape();
    const buttons = this.skillButtons(w, h);
    const topY = landscape
      ? h - Math.max(16, viewport.safeBottom + 10) - 42
      : buttons.tighten.cy - buttons.tighten.r - 16;
    const maxW = landscape ? Math.min(w * 0.5, 320) : Math.min(w * 0.72, 320);
    const font = `12px ${FONT_FAMILY}`;
    const text = clipText(ctx, this.windTarget, maxW - 24, font);
    ctx.font = font;
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(maxW, tw + 24);
    const x = landscape
      ? w / 2 - pillW / 2
      : w - Math.max(14, viewport.safeRight + 10) - pillW;
    fillRoundRect(ctx, x, topY - 12, pillW, 24, 12, 'rgba(12, 12, 16, 0.74)');
    strokeRoundRect(ctx, x, topY - 12, pillW, 24, 12, 'rgba(255, 210, 100, 0.55)', 1);
    drawText(ctx, text, x + pillW / 2, topY + 0.5, { size: 12, align: 'center', color: '#ffe6a3' });
  }

  private drawSkills(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const buttons = this.skillButtons(w, h);
    for (const type of SKILLS) {
      const b = buttons[type];
      const active = this.casting?.type === type;
      const cooling = !active && this.cds[type] > 0;
      const disabled = this.isSkillDisabled(type);
      const pressed = this.anchorLinked && (type === 'tighten' || type === 'relax') && this.skillHeld[type];
      const targetReady = type === 'wind' && !!this.windTarget;

      let alpha = 1;
      if (disabled) alpha = 0.28;
      else if (cooling) alpha = 0.45;

      ctx.save();
      ctx.globalAlpha = alpha;

      if (active || pressed || targetReady) {
        ctx.shadowColor = type === 'wind' && targetReady && !active ? 'rgba(255,200,80,0.5)' : 'rgba(255,200,80,0.4)';
        ctx.shadowBlur = 16;
      }

      ctx.beginPath();
      ctx.arc(b.cx, b.cy, b.r, 0, Math.PI * 2);
      ctx.fillStyle = pressed ? 'rgba(255, 200, 80, 0.3)' : active ? 'rgba(255, 200, 80, 0.22)' : 'rgba(20, 20, 26, 0.62)';
      ctx.fill();

      ctx.lineWidth = 1.6;
      ctx.strokeStyle =
        active || pressed
          ? 'rgba(255, 220, 120, 0.95)'
          : targetReady
            ? 'rgba(255, 220, 120, 0.85)'
            : disabled
              ? 'rgba(255, 255, 255, 0.08)'
              : 'rgba(255, 255, 255, 0.18)';
      ctx.stroke();

      if (active && this.casting) {
        const progress = Math.min(1, this.casting.t / SKILL_CAST[type]);
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, b.r - 3, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 210, 110, 0.95)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      ctx.shadowBlur = 0;

      const small = this.smallText(type, active);
      const nameSize = Math.max(12, Math.min(15, b.r * 0.48));
      drawText(ctx, SKILL_LABELS[type], b.cx, b.cy - (small ? 5 : 0), {
        size: nameSize,
        weight: '700',
        align: 'center',
        color: pressed ? '#fff6d8' : COLORS.ink,
      });
      if (small) {
        drawText(ctx, small, b.cx, b.cy + 11, {
          size: 10,
          align: 'center',
          color: 'rgba(255, 255, 255, 0.62)',
        });
      }
      ctx.restore();
    }
  }

  private smallText(type: SkillType, active: boolean): string {
    if (active && this.casting) {
      const progress = Math.min(1, this.casting.t / SKILL_CAST[type]);
      return `${Math.round(progress * 100)}%`;
    }
    if (!active && this.cds[type] > 0) return `${this.cds[type].toFixed(1)}s`;
    return '';
  }

  private drawHint(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const landscape = this.isLandscape();
    const y = h - Math.max(landscape ? 5 : 8, viewport.safeBottom + (landscape ? 3 : 6));
    const font = `10px ${FONT_FAMILY}`;
    const full = landscape
      ? '左半屏滚动 · 右半屏拖动视角 · 点雷达「回正」复位镜头 · 右下角技能'
      : '左半屏滚动 · 右半屏视角 · 靠近毛线/挂点按住缠绕 · 达标后滚动撞猫';
    const maxW = landscape ? w - 292 : w - 24;
    const text = clipText(ctx, full, maxW, font);
    drawText(ctx, text, w / 2, y, { size: 10, align: 'center', color: 'rgba(255,255,255,0.34)' });
  }

  private formatTime(sec: number): string {
    const t = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }

  private drawEnd(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const res = this.endState;
    if (!res) return;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 8, 12, 0.8)';
    ctx.fillRect(0, 0, w, h);

    const layout = this.endLayout();
    fillRoundRect(ctx, layout.card.x, layout.card.y, layout.card.w, layout.card.h, 20, 'rgba(20, 20, 28, 0.96)');
    strokeRoundRect(ctx, layout.card.x, layout.card.y, layout.card.w, layout.card.h, 20, 'rgba(255, 255, 255, 0.12)', 1);

    drawText(ctx, res.won ? '通关成功！' : '挑战失败', w / 2, layout.titleY, {
      size: 26,
      weight: '800',
      align: 'center',
      color: res.won ? COLORS.gold : '#ff8a9a',
    });
    drawText(ctx, res.won ? '所有猫都被你撞晕了！' : '毛线被猫抢光了', w / 2, layout.subtitleY, {
      size: 12,
      align: 'center',
      color: COLORS.muted,
    });

    const rows: [string, string][] = [
      ['用时', this.formatTime(res.time)],
      ['收集毛线', `${res.yarnCollected.toFixed(1)} m`],
      ['被猫抓住', `${res.timesCaught} 次`],
      ['撞晕猫', `${res.catsStunned} / ${res.totalCats}`],
    ];
    rows.forEach(([k, v], i) => {
      const y = layout.rowsY + i * 36;
      fillRoundRect(ctx, layout.card.x + 22, y, layout.card.w - 44, 30, 9, 'rgba(255,255,255,0.06)');
      drawText(ctx, k, layout.card.x + 36, y + 15.5, { size: 12.5, color: 'rgba(255,255,255,0.72)' });
      drawText(ctx, v, layout.card.x + layout.card.w - 36, y + 15.5, {
        size: 13,
        weight: '600',
        align: 'right',
        color: COLORS.ink,
      });
    });

    drawButton(ctx, layout.restart, '再来一局', { primary: true, size: 14 });
    drawButton(ctx, layout.menu, '返回主菜单', { size: 14 });
    ctx.restore();
  }
}

let activeHud: HUD | null = null;

/** 被抓/撞晕时的屏幕震动反馈 */
export function screenShake(intensity = 1) {
  activeHud?.shake(intensity);
}
