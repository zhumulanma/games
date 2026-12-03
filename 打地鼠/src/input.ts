/** 键鼠输入：指针锁定 + 按键边沿检测 */

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private wheelDelta = 0;
  private locked = false;
  private canvas: HTMLCanvasElement | null = null;
  private onLockChange?: (locked: boolean) => void;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.handleLockChange);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('contextmenu', this.preventContext);
  }

  bindCanvas(canvas: HTMLCanvasElement, onLockChange?: (locked: boolean) => void): void {
    this.canvas = canvas;
    this.onLockChange = onLockChange;
    canvas.addEventListener('click', this.requestLock);
  }

  requestLock = (): void => {
    if (!this.locked && this.canvas) {
      const result = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          /* 浏览器拒绝指针锁定时静默降级，键盘仍可操作 */
        });
      }
    }
  };

  releaseLock(): void {
    if (this.locked) document.exitPointerLock();
  }

  private handleLockChange = (): void => {
    this.locked = document.pointerLockElement === this.canvas;
    this.onLockChange?.(this.locked);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Tab') e.preventDefault();
    if (!this.keys.has(e.code)) this.pressed.add(e.code);
    this.keys.add(e.code);
    if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code) && this.locked) e.preventDefault();
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.locked) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };

  private handleWheel = (e: WheelEvent): void => {
    this.wheelDelta += e.deltaY;
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.pressed.clear();
  };

  private preventContext = (e: Event): void => {
    e.preventDefault();
  };

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  consumeMouse(): { dx: number; dy: number } {
    const result = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return result;
  }

  consumeWheel(): number {
    const d = this.wheelDelta;
    this.wheelDelta = 0;
    return d;
  }

  isLocked(): boolean {
    return this.locked;
  }

  /** 每帧末清理边沿按键 */
  endFrame(): void {
    this.pressed.clear();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('wheel', this.handleWheel);
    document.removeEventListener('pointerlockchange', this.handleLockChange);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('contextmenu', this.preventContext);
    this.canvas?.removeEventListener('click', this.requestLock);
  }
}
