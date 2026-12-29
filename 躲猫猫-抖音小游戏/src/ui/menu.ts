/** 单机主菜单：开始游戏与居中玩法说明 */

import { DIFFICULTY_LABELS, getDifficulty, type Difficulty } from '../config';
import { viewport } from '../platform/runtime';
import type { TouchHandler, TouchPoint } from '../platform/touch';
import {
  COLORS,
  drawButton,
  drawText,
  fillRoundRect,
  hitRect,
  strokeRoundRect,
  type Rect,
} from './draw';

export class MenuUI implements TouchHandler {
  visible = false;
  onStart?: (difficulty: Difficulty) => void;
  onDifficultyChange?: (difficulty: Difficulty) => void;
  difficulty: Difficulty = getDifficulty();

  private hitAreas: { id: string; rect: Rect }[] = [];

  show() {
    this.visible = true;
    this.difficulty = getDifficulty();
  }

  hide() {
    this.visible = false;
  }

  private addHit(id: string, rect: Rect) {
    this.hitAreas.push({ id, rect });
  }

  private handleAction(id: string) {
    if (id.startsWith('diff:')) {
      const next = id.slice(5) as Difficulty;
      if (next === this.difficulty) return;
      this.difficulty = next;
      this.onDifficultyChange?.(next);
      return;
    }
    if (id === 'start') {
      this.hide();
      this.onStart?.(this.difficulty);
    }
  }

  handleTouchStart(t: TouchPoint): boolean {
    if (!this.visible) return false;
    for (const area of this.hitAreas) {
      if (hitRect(area.rect, t.x, t.y)) {
        this.handleAction(area.id);
        break;
      }
    }
    return true;
  }

  handleTouchEnd(_t: TouchPoint) {
    // 菜单按钮在 touchstart 触发
  }

  render(ctx: CanvasRenderingContext2D, w: number, h: number) {
    this.hitAreas = [];

    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, '#1a1a20');
    gradient.addColorStop(1, '#2a2a35');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    const landscape = w > h;
    const panelW = landscape ? Math.min(620, w - 40) : Math.min(360, w - 28);
    const panelX = (w - panelW) / 2;
    const innerW = panelW - (landscape ? 56 : 40);
    const cardH = landscape
      ? Math.min(h - 24, 246)
      : Math.min(h - viewport.safeTop - viewport.safeBottom - 24, 290);
    const top = landscape
      ? Math.max(viewport.safeTop + 8, (h - cardH) / 2)
      : Math.max(viewport.safeTop + 14, (h - cardH) / 2);
    fillRoundRect(ctx, panelX, top, panelW, cardH, 22, 'rgba(20, 20, 28, 0.95)');
    strokeRoundRect(ctx, panelX, top, panelW, cardH, 22, 'rgba(255, 255, 255, 0.1)', 1);

    drawText(ctx, '躲猫猫 · 毛线球', w / 2, top + (landscape ? 30 : 36), {
      size: landscape ? Math.min(28, w * 0.045) : Math.min(32, w * 0.085),
      weight: '800',
      align: 'center',
      color: COLORS.gold,
    });
    drawText(ctx, '单机版 · 滚毛线、躲猫猫、撞晕它们', w / 2, top + (landscape ? 52 : 64), {
      size: 12,
      align: 'center',
      color: COLORS.muted,
    });

    // 只保留简单操作说明、通关条件和失败条件，其余由玩家自行摸索
    let y = top + (landscape ? 70 : 88);
    const tips = [
      '左半屏摇杆移动 · 右半屏拖动视角',
      '右下角技能键 · 按住「缠绕」吸毛线或挂挂点',
      '通关条件：撞晕房间内所有猫',
      '失败条件：失去所有毛',
    ];
    for (const tip of tips) {
      drawText(ctx, `· ${tip}`, w / 2, y, {
        size: landscape ? 11.5 : 12,
        align: 'center',
        color: 'rgba(255,255,255,0.76)',
      });
      y += landscape ? 16 : 18;
    }

    // 难度选择
    y += landscape ? 4 : 8;
    const diffH = landscape ? 34 : 40;
    const diffGap = 8;
    const diffW = (innerW - diffGap * 2) / 3;
    const diffX = panelX + (panelW - innerW) / 2;
    const levels: Difficulty[] = ['easy', 'normal', 'hard'];
    levels.forEach((level, i) => {
      const rect: Rect = { x: diffX + i * (diffW + diffGap), y, w: diffW, h: diffH };
      drawButton(ctx, rect, DIFFICULTY_LABELS[level], {
        primary: this.difficulty === level,
        size: landscape ? 14 : 15,
      });
      this.addHit(`diff:${level}`, rect);
    });

    // 开始按钮
    y += diffH + (landscape ? 10 : 12);
    const buttonW = landscape ? Math.min(innerW, 280) : innerW;
    const startRect: Rect = { x: (w - buttonW) / 2, y, w: buttonW, h: landscape ? 42 : 50 };
    drawButton(ctx, startRect, '开始游戏', { primary: true, size: landscape ? 17 : 18 });
    this.addHit('start', startRect);
  }
}
