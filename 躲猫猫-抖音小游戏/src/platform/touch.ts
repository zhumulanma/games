import { getTT, isTT } from './shim';

export interface TouchPoint {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
}

export interface TouchHandler {
  handleTouchStart?(t: TouchPoint): boolean | void;
  handleTouchMove?(t: TouchPoint): void;
  handleTouchEnd?(t: TouchPoint): void;
}

/**
 * 触摸路由：按触摸点 id 把事件分发给捕获它的处理器（UI 优先，其次摇杆/视角）。
 * 小游戏用 tt.onTouchStart/Move/End/Cancel，多指可同时操作摇杆、视角与技能键。
 */
export class TouchRouter {
  handlers: TouchHandler[] = [];
  onFirstTouch?: () => void;

  private readonly points = new Map<number, { handler: TouchHandler; point: TouchPoint }>();
  private started = false;

  constructor() {
    this.bind();
  }

  private bind() {
    if (this.started) return;
    const ttApi = getTT();
    if (!isTT() || !ttApi?.onTouchStart) return;
    this.started = true;

    ttApi.onTouchStart((event: any) => {
      try {
        this.onFirstTouch?.();
      } catch (err) {
        console.warn('[触摸] 首次触摸初始化失败', err);
      }
      const list = event.changedTouches || event.touches || [];
      for (const raw of list) {
        const id = raw.identifier ?? Math.random();
        // 部分运行时（含开发者工具模拟器）会对同一触摸点重复派发 touchstart，这里去重
        if (this.points.has(id)) continue;
        const x = raw.clientX ?? raw.pageX ?? raw.x ?? 0;
        const y = raw.clientY ?? raw.pageY ?? raw.y ?? 0;
        const point: TouchPoint = { id, x, y, startX: x, startY: y };
        let captured: TouchHandler | null = null;
        for (const handler of this.handlers) {
          if (handler.handleTouchStart?.(point)) {
            captured = handler;
            break;
          }
        }
        if (captured) this.points.set(id, { handler: captured, point });
      }
    });

    ttApi.onTouchMove?.((event: any) => {
      const list = event.touches || event.changedTouches || [];
      const seen = new Set<number>();
      for (const raw of list) {
        const id = raw.identifier ?? 0;
        const entry = this.points.get(id);
        if (!entry) continue;
        seen.add(id);
        entry.point.x = raw.clientX ?? raw.pageX ?? raw.x ?? entry.point.x;
        entry.point.y = raw.clientY ?? raw.pageY ?? raw.y ?? entry.point.y;
        entry.handler.handleTouchMove?.(entry.point);
      }
    });

    const finish = (event: any) => {
      const list = event.changedTouches || event.touches || [];
      for (const raw of list) {
        const id = raw.identifier ?? 0;
        const entry = this.points.get(id);
        if (!entry) continue;
        entry.point.x = raw.clientX ?? raw.pageX ?? raw.x ?? entry.point.x;
        entry.point.y = raw.clientY ?? raw.pageY ?? raw.y ?? entry.point.y;
        entry.handler.handleTouchEnd?.(entry.point);
        this.points.delete(id);
      }
    };
    ttApi.onTouchEnd?.(finish);
    ttApi.onTouchCancel?.(finish);
  }
}
