/** Canvas 2D 绘制工具：小游戏没有 DOM/CSS，UI 全部由 2D 画布绘制 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FONT_FAMILY = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

export const COLORS = {
  bg: '#14141a',
  panel: 'rgba(18, 18, 24, 0.62)',
  panelBorder: 'rgba(255, 255, 255, 0.1)',
  ink: 'rgba(255, 255, 255, 0.92)',
  muted: 'rgba(255, 255, 255, 0.48)',
  gold: '#ffd166',
  goldDark: '#3a2a12',
  red: '#ff3355',
  card: 'rgba(20, 20, 28, 0.95)',
  cardAlt: 'rgba(255, 255, 255, 0.08)',
};

export function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

export function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string,
) {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

export function strokeRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string,
  lineWidth = 1,
) {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

export interface TextOptions {
  size?: number;
  weight?: string;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  alpha?: number;
}

export function drawText(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  options: TextOptions = {},
) {
  const prevAlpha = ctx.globalAlpha;
  if (options.alpha !== undefined) ctx.globalAlpha = options.alpha;
  ctx.fillStyle = options.color ?? COLORS.ink;
  ctx.font = `${options.weight ?? 'normal'} ${options.size ?? 14}px ${FONT_FAMILY}`;
  ctx.textAlign = options.align ?? 'left';
  ctx.textBaseline = options.baseline ?? 'middle';
  ctx.fillText(String(value), x, y);
  ctx.globalAlpha = prevAlpha;
}

export function clipText(ctx: CanvasRenderingContext2D, value: string, maxWidth: number, font: string): string {
  ctx.font = font;
  if (ctx.measureText(value).width <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export interface ButtonOptions {
  primary?: boolean;
  disabled?: boolean;
  size?: number;
}

export function drawButton(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  label: string,
  options: ButtonOptions = {},
) {
  const disabled = !!options.disabled;
  const primary = !!options.primary && !disabled;
  fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, 12, disabled ? 'rgba(255,255,255,0.06)' : primary ? '#ffd166' : 'rgba(255,255,255,0.12)');
  if (!primary) {
    strokeRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, 12, 'rgba(255,255,255,0.12)', 1);
  }
  drawText(ctx, label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5, {
    align: 'center',
    size: options.size ?? 16,
    weight: '700',
    color: disabled ? 'rgba(255,255,255,0.3)' : primary ? '#2b1d06' : COLORS.ink,
  });
}

export function hitRect(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

export function hitCircle(cx: number, cy: number, radius: number, x: number, y: number): boolean {
  return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= radius * radius;
}
