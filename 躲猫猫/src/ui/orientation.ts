/** 是否为移动端触屏设备 */
export function isMobileTouch(): boolean {
  return window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/**
 * 手机端尝试进入全屏并锁定横屏。
 * 必须在用户手势（点击）回调内调用；不支持的浏览器由 CSS 横屏提示兜底。
 */
export function lockLandscapeIfMobile() {
  if (!isMobileTouch()) return;
  const root = document.documentElement as HTMLElement & {
    requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
  };
  const lock = () => {
    try {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      orientation?.lock?.('landscape')?.catch(() => {});
    } catch {
      // 浏览器不支持 orientation.lock 时忽略，由竖屏遮罩提示用户旋转手机
    }
  };
  try {
    if (!document.fullscreenElement && root.requestFullscreen) {
      root.requestFullscreen({ navigationUI: 'hide' }).then(lock).catch(lock);
    } else {
      lock();
    }
  } catch {
    lock();
  }
}
