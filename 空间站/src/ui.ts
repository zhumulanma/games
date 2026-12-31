import { MODULES, ModuleInfo } from './data';
import { INTERIOR_MODULES, InteriorModuleDef, HotspotDef } from './interiorData';
import { ViewTarget, ViewPerspective } from './viewing';
import { EVA_TASKS, EvaTaskDef } from './evaData';
import { ExpState } from './experiences';

export interface UIHandlers {
  onStart(): void;
  onContinue(): void;
  onHelp(): void;
  onSettings(): void;
  onBackHome(): void;
  onHudSettings(): void;
  onAutoRotate(): void;
  onLabels(): void;
  onExplode(): void;
  onAssembly(): void;
  onResetView(): void;
  onSoundToggle(): void;
  onResetProgress(): void;
  onFavorite(): void;
  onFollow(): void;
  onShare(): void;
  onLabelClick(id: string): void;
  onEnterInterior(id: string): void;
  onHudEnterInterior(): void;
  onInteriorBack(): void;
  onSwitchModule(id: string): void;
  onHotspotClick(key: string): void;
  onHudViewing(): void;
  onExitViewing(): void;
  onViewTarget(target: ViewTarget): void;
  onViewTime(scale: number): void;
  onViewPerspective(p: ViewPerspective): void;
  onJoystick(x: number, y: number): void;
  onEvaStart(): void;
  onEvaBack(): void;
  onTaskMarkerClick(id: string): void;
  onStartRepair(id: string): void;
  onHotspotAction(key: string): void;
  onExpAction(id: string): void;
}

type ScreenName = 'home' | 'info' | 'help' | 'settings' | 'confirm' | 'legacy' | 'hotspot' | 'evatask' | 'exp';

const SCREEN_KEYS: ScreenName[] = ['home', 'info', 'help', 'settings', 'confirm', 'legacy', 'hotspot', 'evatask', 'exp'];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeButton(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

function sectionTitle(text: string): HTMLDivElement {
  return el('div', 'section-title', text);
}

export class UI {
  private handlers: UIHandlers;
  private labelsRoot: HTMLElement;
  private screens: Record<ScreenName, HTMLElement>;
  private loadingScreen: HTMLElement;
  private hud: HTMLElement;
  private caption: HTMLElement;
  private toast: HTMLElement;
  private toastTimer = 0;

  readonly btnStart: HTMLButtonElement;
  readonly btnContinue: HTMLButtonElement;
  readonly btnAutoRotate: HTMLButtonElement;
  readonly btnLabels: HTMLButtonElement;
  readonly btnExplode: HTMLButtonElement;
  readonly btnAssembly: HTMLButtonElement;
  readonly btnResetView: HTMLButtonElement;
  readonly btnSound: HTMLButtonElement;
  readonly btnResetProgress: HTMLButtonElement;
  readonly btnFavorite: HTMLButtonElement;
  readonly btnFollow: HTMLButtonElement;
  readonly btnShare: HTMLButtonElement;

  private progressEl: HTMLElement;
  private infoCard: HTMLElement;
  private hotspotCard: HTMLElement;
  private confirmTitle: HTMLElement;
  private confirmMsg: HTMLElement;
  private confirmOk: HTMLButtonElement;
  private confirmCancel: HTMLButtonElement;
  private pendingConfirm: { ok: () => void; cancel: () => void } | null = null;
  private modalStack: (ScreenName | null)[] = [];
  private labels: Record<string, HTMLButtonElement> = {};
  private hotspots: Record<string, HTMLButtonElement> = {};

  private interiorHud: HTMLElement;
  private interiorTabs: HTMLElement;
  private interiorTabBtns: Record<string, HTMLButtonElement> = {};
  private interiorNameEl: HTMLElement;
  private interiorProgressEl: HTMLElement;
  private joy: HTMLElement;
  private joyKnob: HTMLElement;

  private viewingHud: HTMLElement;
  private viewTargetPill: HTMLElement;
  private viewStatusEl: HTMLElement;
  private viewStatsEl: HTMLElement;
  private viewButtons: Record<string, HTMLButtonElement> = {};

  private fade: HTMLElement;
  private fadeTimer = 0;

  private evaHud: HTMLElement;
  private evaProgressEl: HTMLElement;
  private evaTaskListEl: HTMLElement;
  private evaJoyKnob: HTMLElement;
  private evaVisor: HTMLElement;
  private evaTaskCard: HTMLElement;
  private repairPanel: HTMLElement;
  private repairLabel: HTMLElement;
  private repairFill: HTMLElement;
  private taskMarkers: Record<string, HTMLButtonElement> = {};

  private expCanvas: HTMLCanvasElement;
  private expCtx: CanvasRenderingContext2D | null = null;
  private expStatusEl: HTMLElement;
  private expProgressFill: HTMLElement;
  private expActionsEl: HTMLElement;
  private expStateLabel: HTMLElement;
  private expActionSig = '';
  private homeProgressEl: HTMLElement;
  private homeProgressPct: HTMLElement;
  private homeProgressFill: HTMLElement;
  private homeProgressDetail: HTMLElement;
  private settingsProgressEl: HTMLElement;
  private interiorExpEl: HTMLElement;

  constructor(handlers: UIHandlers) {
    this.handlers = handlers;
    this.labelsRoot = document.getElementById('labels') as HTMLElement;
    const uiRoot = document.getElementById('ui') as HTMLElement;

    // 加载界面
    this.loadingScreen = el('div', 'screen screen-loading active');
    const loadingBox = el('div', 'loading-box');
    const ring = el('div', 'loading-ring');
    const loadTitle = el('div', 'loading-title', '天宫穷游记');
    const loadSub = el('div', 'loading-sub', '正在准备空间站…');
    loadingBox.append(ring, loadTitle, loadSub);
    this.loadingScreen.append(loadingBox);
    uiRoot.append(this.loadingScreen);

    // 主界面
    const home = el('div', 'screen home-screen');
    const panel = el('div', 'home-panel');
    const brand = el('div', 'home-brand', '中国空间站科普互动');
    const title = el('h1', 'home-title', '天宫穷游记');
    const sub = el('p', 'home-sub', '走进中国空间站，参观核心舱与实验舱，体验太空生活与科学实验，穿一次舱外航天服，看一眼 400 公里外的地球。');

    this.homeProgressEl = el('div', 'home-progress hidden');
    const hpHead = el('div', 'home-progress-head');
    hpHead.append(el('span', '', '探索进度'), (this.homeProgressPct = el('span', 'home-progress-pct', '0%')));
    const hpBar = el('div', 'home-progress-bar');
    this.homeProgressFill = el('div', 'home-progress-fill');
    hpBar.append(this.homeProgressFill);
    this.homeProgressDetail = el('div', 'home-progress-detail', '');
    this.homeProgressEl.append(hpHead, hpBar, this.homeProgressDetail);

    const actions = el('div', 'home-actions');

    this.btnStart = makeButton('开始探索', 'btn primary', () => this.handlers.onStart());
    this.btnContinue = makeButton('继续探索', 'btn', () => this.handlers.onContinue());
    this.btnContinue.classList.add('hidden');
    const btnHelp = makeButton('操作说明', 'btn', () => this.handlers.onHelp());
    const btnSettings = makeButton('设置', 'btn', () => this.handlers.onSettings());
    actions.append(this.btnStart, this.btnContinue, btnHelp, btnSettings);

    const social = el('div', 'home-social');
    this.btnFavorite = makeButton('收藏', 'btn small', () => this.handlers.onFavorite());
    this.btnFollow = makeButton('关注', 'btn small', () => this.handlers.onFollow());
    this.btnShare = makeButton('分享', 'btn small', () => this.handlers.onShare());
    social.append(this.btnFavorite, this.btnFollow, this.btnShare);

    const note = el('p', 'home-note', '科普示意 · 数据来自公开资料 · 横屏体验更佳');
    panel.append(brand, title, sub, this.homeProgressEl, actions, social, note);
    home.append(panel);
    uiRoot.append(home);

    // 外部场景 HUD
    this.hud = el('div', 'hud');
    const hudTop = el('div', 'hud-top');
    const hudLeft = el('div', 'hud-left');
    const hudBrand = el('div', 'hud-brand', '天宫穷游记');
    this.progressEl = el('div', 'pill', '已了解 0 / 5');
    hudLeft.append(hudBrand, this.progressEl);
    const hudRight = el('div', 'hud-right');
    const btnBack = makeButton('返回主页', 'btn small', () => this.handlers.onBackHome());
    const btnHudSettings = makeButton('设置', 'btn small', () => this.handlers.onHudSettings());
    hudRight.append(btnBack, btnHudSettings);
    hudTop.append(hudLeft, hudRight);

    const hudBottom = el('div', 'hud-bottom');
    this.btnAutoRotate = makeButton('自动旋转', 'btn small toggle active', () => this.handlers.onAutoRotate());
    this.btnLabels = makeButton('结构标注', 'btn small toggle active', () => this.handlers.onLabels());
    this.btnExplode = makeButton('拆解视图', 'btn small toggle', () => this.handlers.onExplode());
    this.btnAssembly = makeButton('组装演示', 'btn small', () => this.handlers.onAssembly());
    this.btnResetView = makeButton('重置视角', 'btn small', () => this.handlers.onResetView());
    const btnEnterInterior = makeButton('进入舱内', 'btn small accent', () => this.handlers.onHudEnterInterior());
    const btnViewing = makeButton('观景模式', 'btn small accent', () => this.handlers.onHudViewing());
    const btnEva = makeButton('太空行走', 'btn small accent', () => this.handlers.onEvaStart());
    hudBottom.append(this.btnAutoRotate, this.btnLabels, this.btnExplode, this.btnAssembly, this.btnResetView, btnEnterInterior, btnViewing, btnEva);

    const hint = el('div', 'hud-hint', '拖动旋转 · 双指或滚轮缩放 · 点击舱段查看信息');
    this.hud.append(hudTop, hudBottom, hint);
    uiRoot.append(this.hud);

    this.caption = el('div', 'caption');
    uiRoot.append(this.caption);

    // 舱段信息弹层
    const info = el('div', 'screen');
    this.infoCard = el('div', 'modal-card info-card');
    info.append(this.infoCard);
    uiRoot.append(info);

    // 舱内热点弹层
    const hotspot = el('div', 'screen');
    this.hotspotCard = el('div', 'modal-card info-card hotspot-card');
    hotspot.append(this.hotspotCard);
    uiRoot.append(hotspot);

    // 舱外维修任务弹层
    const evaTask = el('div', 'screen');
    this.evaTaskCard = el('div', 'modal-card info-card eva-task-card');
    evaTask.append(this.evaTaskCard);
    uiRoot.append(evaTask);

    // 互动体验弹层
    const exp = el('div', 'screen');
    const expCard = el('div', 'modal-card info-card exp-card');
    const expHead = el('div', 'info-head');
    const expTitleWrap = el('div', 'info-title-wrap');
    this.expStateLabel = el('h2', 'modal-title', '互动体验');
    expTitleWrap.append(this.expStateLabel, el('span', 'info-state', '舱内互动体验'));
    expHead.append(expTitleWrap, makeButton('关闭', 'btn small', () => this.closeModal()));
    const expCanvasWrap = el('div', 'exp-canvas-wrap');
    this.expCanvas = el('canvas', 'exp-canvas');
    expCanvasWrap.append(this.expCanvas);
    this.expStatusEl = el('div', 'exp-status', '');
    const expProgress = el('div', 'exp-progress');
    this.expProgressFill = el('div', 'exp-progress-fill');
    expProgress.append(this.expProgressFill);
    this.expActionsEl = el('div', 'exp-actions');
    expCard.append(expHead, expCanvasWrap, this.expStatusEl, expProgress, this.expActionsEl);
    exp.append(expCard);
    uiRoot.append(exp);

    // 舱内参观 HUD
    this.interiorHud = el('div', 'hud interior-hud');
    const iTop = el('div', 'hud-top');
    const iLeft = el('div', 'hud-left');
    iLeft.append(el('span', 'hud-brand', '舱内参观'));
    this.interiorTabs = el('div', 'interior-tabs');
    for (const m of INTERIOR_MODULES) {
      const tab = makeButton(m.short, 'btn small tab', () => this.handlers.onSwitchModule(m.id));
      tab.setAttribute('data-module', m.id);
      this.interiorTabs.append(tab);
      this.interiorTabBtns[m.id] = tab;
    }
    iLeft.append(this.interiorTabs);
    const iRight = el('div', 'hud-right');
    iRight.append(makeButton('返回外部', 'btn small', () => this.handlers.onInteriorBack()));
    iTop.append(iLeft, iRight);

    const iInfo = el('div', 'interior-info');
    this.interiorNameEl = el('span', 'pill', '');
    this.interiorProgressEl = el('span', 'pill', '已发现 0 / 0');
    this.interiorExpEl = el('span', 'pill', '互动体验 0 / 0');
    iInfo.append(this.interiorNameEl, this.interiorProgressEl, this.interiorExpEl);

    const iJoy = this.buildJoystick();
    this.joy = iJoy.root;
    this.joyKnob = iJoy.knob;

    const iHint = el('div', 'interior-hint', '摇杆或方向键移动 · 拖动画面转向 · 点击热点查看介绍');
    this.interiorHud.append(iTop, iInfo, this.joy, iHint);
    uiRoot.append(this.interiorHud);

    // 观景模式 HUD
    this.viewingHud = el('div', 'hud viewing-hud');
    const vTop = el('div', 'hud-top');
    const vLeft = el('div', 'hud-left');
    vLeft.append(el('span', 'hud-brand', '观景模式'));
    this.viewTargetPill = el('span', 'pill', '地球');
    vLeft.append(this.viewTargetPill);
    const vRight = el('div', 'hud-right');
    vRight.append(makeButton('返回', 'btn small', () => this.handlers.onExitViewing()));
    vTop.append(vLeft, vRight);

    const viewData = el('div', 'view-data');
    viewData.append(
      el('div', 'view-facts', '轨道高度 400 公里 · 飞行速度 7.68 公里/秒 · 周期约 92 分钟 · 倾角 41.5 度'),
      (this.viewStatusEl = el('div', 'view-status', '当前处于 光照区')),
      (this.viewStatsEl = el('div', 'view-stats', '已绕行 0 圈 · 日出 0 次 · 日落 0 次 · 在轨模拟 0 小时 0 分'))
    );

    const vBottom = el('div', 'view-bottom');
    vBottom.append(
      this.makeViewGroup('视角', [
        { key: 'persp:porthole', text: '舷窗视角', onClick: () => this.handlers.onViewPerspective('porthole') },
        { key: 'persp:eva', text: '舱外视角', onClick: () => this.handlers.onViewPerspective('eva') }
      ]),
      this.makeViewGroup('目标', [
        { key: 'target:earth', text: '地球', onClick: () => this.handlers.onViewTarget('earth') },
        { key: 'target:moon', text: '月球', onClick: () => this.handlers.onViewTarget('moon') },
        { key: 'target:stars', text: '星空', onClick: () => this.handlers.onViewTarget('stars') }
      ]),
      this.makeViewGroup('时间', [
        { key: 'time:1', text: '1 倍', onClick: () => this.handlers.onViewTime(1) },
        { key: 'time:10', text: '10 倍', onClick: () => this.handlers.onViewTime(10) },
        { key: 'time:60', text: '60 倍', onClick: () => this.handlers.onViewTime(60) }
      ])
    );
    this.viewingHud.append(vTop, viewData, vBottom);
    uiRoot.append(this.viewingHud);

    // 太空行走 HUD
    this.evaHud = el('div', 'hud eva-hud');
    const eTop = el('div', 'hud-top');
    const eLeft = el('div', 'hud-left');
    eLeft.append(el('span', 'hud-brand', '太空行走'));
    this.evaProgressEl = el('span', 'pill', '已完成 0 / 4');
    eLeft.append(this.evaProgressEl);
    const eRight = el('div', 'hud-right');
    eRight.append(makeButton('返回', 'btn small', () => this.handlers.onEvaBack()));
    eTop.append(eLeft, eRight);

    this.evaTaskListEl = el('div', 'eva-tasks');
    const eJoy = this.buildJoystick();
    this.evaJoyKnob = eJoy.knob;

    this.repairPanel = el('div', 'repair-panel');
    this.repairLabel = el('div', 'repair-label', '正在维修');
    const repairTrack = el('div', 'repair-track');
    this.repairFill = el('div', 'repair-fill');
    repairTrack.append(this.repairFill);
    this.repairPanel.append(this.repairLabel, repairTrack);

    const eHint = el('div', 'interior-hint', '摇杆或方向键移动 · 拖动画面转向 · 点击设备标记进行维修');
    this.evaHud.append(eTop, this.evaTaskListEl, eJoy.root, this.repairPanel, eHint);
    uiRoot.append(this.evaHud);

    // 面窗遮罩（放在画布上方、HUD 下方）
    this.evaVisor = el('div', 'eva-visor');
    const stageEl = document.getElementById('stage');
    if (stageEl) stageEl.append(this.evaVisor);

    // 操作说明
    const help = el('div', 'screen');
    const helpCard = el('div', 'modal-card');
    const helpTitle = el('h2', 'modal-title', '操作说明');
    const helpList = el('div', 'help-list');
    const helpItems = [
      '外部场景：拖动旋转视角，双指或滚轮缩放；点击舱段或舱段名称查看介绍。',
      '舱内参观：左侧摇杆或方向键移动，拖动画面转向；点击舱内热点查看介绍，点击舷窗观景热点进入观景模式。',
      '观景模式：可切换地球、月球、星空，切换舷窗视角与舱外视角，并调整时间倍率观察地球转动和日出日落。',
      '太空行走：从外部工具栏或问天气闸舱进入，靠近舱外设备标记后点击开始维修，完成后设备指示灯变为绿色。',
      '舱内互动体验：在生活舱与实验舱点击带互动体验的热点，按弹层提示操作，完成太空厨房、跑台、自行车、太空种植、变重力、燃烧实验、机械臂、载荷出舱和舱门开关等体验。',
      '底部工具栏可切换自动旋转、结构标注、拆解视图，也可以观看组装演示、进入舱内、观景或太空行走。',
      '本作品为科普示意，模型按公开尺寸比例还原，数据依据公开资料整理。'
    ];
    for (const item of helpItems) {
      helpList.append(el('p', 'help-item', item));
    }
    const helpActions = el('div', 'modal-actions');
    helpActions.append(makeButton('知道了', 'btn primary', () => this.closeModal()));
    helpCard.append(helpTitle, helpList, helpActions);
    help.append(helpCard);
    uiRoot.append(help);

    // 设置
    const settings = el('div', 'screen');
    const settingsCard = el('div', 'modal-card');
    const settingsTitle = el('h2', 'modal-title', '设置');
    const settingsBody = el('div', 'settings-body');

    const soundRow = el('div', 'setting-row');
    soundRow.append(el('span', 'setting-label', '交互音效'));
    this.btnSound = makeButton('音效：开', 'btn small', () => this.handlers.onSoundToggle());
    soundRow.append(this.btnSound);

    const socialRow = el('div', 'setting-row');
    socialRow.append(el('span', 'setting-label', '支持本作品'));
    const socialBtns = el('div', 'setting-btns');
    socialBtns.append(
      makeButton('收藏', 'btn small', () => this.handlers.onFavorite()),
      makeButton('关注', 'btn small', () => this.handlers.onFollow()),
      makeButton('分享', 'btn small', () => this.handlers.onShare())
    );
    socialRow.append(socialBtns);

    const resetRow = el('div', 'setting-row');
    resetRow.append(el('span', 'setting-label', '探索进度'));
    this.settingsProgressEl = el('span', 'setting-progress', '');
    this.btnResetProgress = makeButton('重置进度', 'btn small', () => this.handlers.onResetProgress());
    resetRow.append(this.settingsProgressEl, this.btnResetProgress);

    const about = el('div', 'about-box');
    about.append(el('div', 'section-title', '关于本作品'));
    about.append(
      el(
        'p',
        'about-text',
        '“天宫穷游记”是以中国空间站为主题的科普互动作品。模型为科普示意，尺寸与数据依据公开资料整理；作品纯离线运行，不收集任何个人信息。'
      )
    );

    settingsBody.append(soundRow, socialRow, resetRow, about);
    const settingsActions = el('div', 'modal-actions');
    settingsActions.append(makeButton('关闭', 'btn primary', () => this.closeModal()));
    settingsCard.append(settingsTitle, settingsBody, settingsActions);
    settings.append(settingsCard);
    uiRoot.append(settings);

    // 确认弹层
    const confirm = el('div', 'screen');
    const confirmCard = el('div', 'modal-card');
    this.confirmTitle = el('h2', 'modal-title', '请确认');
    this.confirmMsg = el('p', 'modal-message', '');
    const confirmActions = el('div', 'modal-actions');
    this.confirmCancel = makeButton('取消', 'btn', () => {
      const pending = this.pendingConfirm;
      this.pendingConfirm = null;
      this.closeModal();
      if (pending) pending.cancel();
    });
    this.confirmOk = makeButton('确认', 'btn primary', () => {
      const pending = this.pendingConfirm;
      this.pendingConfirm = null;
      this.closeModal();
      if (pending) pending.ok();
    });
    confirmActions.append(this.confirmCancel, this.confirmOk);
    confirmCard.append(this.confirmTitle, this.confirmMsg, confirmActions);
    confirm.append(confirmCard);
    uiRoot.append(confirm);

    // 低版本提示弹层
    const legacy = el('div', 'screen');
    const legacyCard = el('div', 'modal-card');
    legacyCard.append(
      el('h2', 'modal-title', '当前版本暂不支持'),
      el('p', 'modal-message', '当前抖音版本暂不支持该互动能力，更新至最新版抖音即可体验。'),
      (() => {
        const row = el('div', 'modal-actions');
        row.append(makeButton('继续体验', 'btn primary', () => this.closeModal()));
        return row;
      })()
    );
    legacy.append(legacyCard);
    uiRoot.append(legacy);

    // 转场遮罩
    this.fade = el('div', 'fade-mask');
    uiRoot.append(this.fade);

    // 轻提示
    this.toast = el('div', 'toast');
    uiRoot.append(this.toast);

    // 横屏提示
    const rotateTip = el('div', 'rotate-tip', '横屏观看效果更佳');
    uiRoot.append(rotateTip);

    this.screens = {
      home,
      info,
      help,
      settings,
      confirm,
      legacy,
      hotspot,
      evatask: evaTask,
      exp
    };
  }

  private buildJoystick(): { root: HTMLElement; knob: HTMLElement } {
    const root = el('div', 'joy');
    const knob = el('div', 'joy-knob');
    root.append(knob);
    let joyId = -1;
    const updateJoy = (e: PointerEvent): void => {
      const rect = root.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const max = rect.width * 0.3;
      const d = Math.hypot(dx, dy);
      if (d > max) {
        dx = (dx / d) * max;
        dy = (dy / d) * max;
      }
      knob.style.transform = `translate(-50%, -50%) translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      this.handlers.onJoystick(dx / max, dy / max);
    };
    root.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      joyId = e.pointerId;
      try {
        root.setPointerCapture(e.pointerId);
      } catch (err) {
        // 忽略不支持指针捕获的环境
      }
      updateJoy(e);
    });
    root.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyId) return;
      e.preventDefault();
      updateJoy(e);
    });
    const endJoy = (e: PointerEvent): void => {
      if (e.pointerId !== joyId) return;
      joyId = -1;
      knob.style.transform = 'translate(-50%, -50%)';
      this.handlers.onJoystick(0, 0);
    };
    root.addEventListener('pointerup', endJoy);
    root.addEventListener('pointercancel', endJoy);
    return { root, knob };
  }

  private makeViewGroup(label: string, items: { key: string; text: string; onClick: () => void }[]): HTMLElement {
    const g = el('div', 'view-group');
    g.append(el('span', 'view-group-label', label));
    for (const it of items) {
      const b = makeButton(it.text, 'btn small view-btn', it.onClick);
      b.setAttribute('data-key', it.key);
      this.viewButtons[it.key] = b;
      g.append(b);
    }
    return g;
  }

  addHotspot(key: string, text: string, isView: boolean, onClick: (key: string) => void): HTMLButtonElement {
    const b = el('button', isView ? 'hotspot3d view hidden' : 'hotspot3d hidden', text);
    b.type = 'button';
    b.setAttribute('data-hotspot', key);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(key);
    });
    this.labelsRoot.append(b);
    this.hotspots[key] = b;
    return b;
  }

  getHotspot(key: string): HTMLButtonElement | undefined {
    return this.hotspots[key];
  }

  hideAllHotspots(): void {
    for (const key of Object.keys(this.hotspots)) {
      this.hotspots[key].classList.add('hidden');
    }
  }

  setHotspotViewed(key: string, viewed: boolean): void {
    const node = this.hotspots[key];
    if (node) node.classList.toggle('viewed', viewed);
  }

  setHotspotInfo(hs: HotspotDef, moduleName: string, viewed: boolean, canEva: boolean, expAvailable: boolean, expDone: boolean, hotspotKey: string): void {
    this.hotspotCard.replaceChildren();
    const head = el('div', 'info-head');
    const wrap = el('div', 'info-title-wrap');
    wrap.append(
      el('h2', 'modal-title', hs.name),
      el('span', 'info-state', `${moduleName} · ${viewed ? '已发现' : '首次发现'}`)
    );
    const closeBtn = makeButton('关闭', 'btn small', () => this.closeModal());
    head.append(wrap, closeBtn);

    const desc = el('p', 'info-text', hs.desc);
    const factTitle = sectionTitle('小知识');
    const fact = el('p', 'info-text', hs.fact);

    this.hotspotCard.append(head, desc, factTitle, fact);
    if (hs.interactive && !canEva) {
      const note = el('div', 'interactive-note');
      if (expAvailable) {
        note.append(
          el('span', 'tag', expDone ? '已完成' : '互动体验'),
          el('span', 'interactive-text', `${hs.interactive} · ${expDone ? '已完成，可再次体验' : '点击下方按钮开始体验'}`)
        );
      } else {
        note.append(el('span', 'tag', '互动体验'), el('span', 'interactive-text', `${hs.interactive} · 后续版本开放`));
      }
      this.hotspotCard.append(note);
    }
    const actions = el('div', 'modal-actions');
    if (canEva) {
      actions.append(makeButton('穿舱外航天服出舱', 'btn primary', () => this.handlers.onEvaStart()));
      actions.append(makeButton('知道了', 'btn', () => this.closeModal()));
    } else if (expAvailable) {
      actions.append(makeButton(expDone ? '再次体验' : '开始体验', 'btn primary', () => this.handlers.onHotspotAction(hotspotKey)));
      actions.append(makeButton('关闭', 'btn', () => this.closeModal()));
    } else {
      actions.append(makeButton('知道了', 'btn primary', () => this.closeModal()));
    }
    this.hotspotCard.append(actions);
  }

  setInteriorHud(visible: boolean): void {
    this.interiorHud.classList.toggle('active', visible);
    if (!visible) {
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
    }
  }

  setInteriorModule(def: InteriorModuleDef, viewed: number, total: number): void {
    this.interiorNameEl.textContent = def.name;
    this.interiorProgressEl.textContent = `已发现 ${viewed} / ${total}`;
  }

  setInteriorProgress(viewed: number, total: number): void {
    this.interiorProgressEl.textContent = `已发现 ${viewed} / ${total}`;
  }

  setInteriorTab(activeId: string): void {
    for (const id of Object.keys(this.interiorTabBtns)) {
      this.setToggle(this.interiorTabBtns[id], id === activeId);
    }
  }

  setViewingHud(visible: boolean): void {
    this.viewingHud.classList.toggle('active', visible);
  }

  setViewingSelection(target: ViewTarget, perspective: ViewPerspective, timeScale: number): void {
    const active: Record<string, boolean> = {};
    active['persp:' + perspective] = true;
    active['target:' + target] = true;
    active['time:' + timeScale] = true;
    for (const key of Object.keys(this.viewButtons)) {
      this.setToggle(this.viewButtons[key], !!active[key]);
    }
    this.viewTargetPill.textContent = target === 'earth' ? '地球' : target === 'moon' ? '月球' : '星空';
  }

  setViewingData(sunlit: boolean, orbits: number, sunrise: number, sunset: number, simText: string): void {
    this.viewStatusEl.textContent = sunlit ? '当前处于 光照区' : '当前处于 阴影区';
    this.viewStatusEl.classList.toggle('shadow', !sunlit);
    this.viewStatsEl.textContent = `已绕行 ${orbits} 圈 · 日出 ${sunrise} 次 · 日落 ${sunset} 次 · 在轨模拟 ${simText}`;
  }

  flash(): void {
    this.fade.classList.add('show');
    if (this.fadeTimer) window.clearTimeout(this.fadeTimer);
    this.fadeTimer = window.setTimeout(() => {
      this.fade.classList.remove('show');
    }, 220);
  }

  setupExp(title: string): void {
    this.expStateLabel.textContent = title;
    this.expStatusEl.textContent = '';
    this.expProgressFill.style.width = '0%';
    this.expProgressFill.classList.remove('done');
    this.expActionsEl.replaceChildren();
    this.expActionSig = '';
    this.expCtx = this.expCanvas.getContext('2d');
  }

  isExpOpen(): boolean {
    return this.screens.exp.classList.contains('active');
  }

  renderExp(state: ExpState): void {
    const canvas = this.expCanvas;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(rect.width * dpr);
    const ch = Math.round(rect.height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = this.expCtx || canvas.getContext('2d');
    if (!ctx) return;
    this.expCtx = ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, rect.width, rect.height);
    ctx.clip();
    const scale = Math.min(rect.width / 600, rect.height / 240);
    ctx.translate((rect.width - 600 * scale) / 2, (rect.height - 240 * scale) / 2);
    ctx.scale(scale, scale);
    state.draw(ctx, 600, 240, performance.now() / 1000);
    ctx.restore();

    if (this.expStatusEl.textContent !== state.status) this.expStatusEl.textContent = state.status;
    this.expProgressFill.style.width = `${Math.round(Math.max(0, Math.min(1, state.progress)) * 100)}%`;
    this.expProgressFill.classList.toggle('done', state.done);
    const sig = state.actions.map((a) => `${a.id}|${a.label}|${a.primary ? 1 : 0}|${a.disabled ? 1 : 0}`).join(';');
    if (sig !== this.expActionSig) {
      this.expActionSig = sig;
      this.expActionsEl.replaceChildren();
      for (const a of state.actions) {
        const b = makeButton(a.label, a.primary ? 'btn small primary' : 'btn small', () => this.handlers.onExpAction(a.id));
        if (a.disabled) b.disabled = true;
        this.expActionsEl.append(b);
      }
      if (state.done) {
        this.expActionsEl.append(makeButton('完成体验', 'btn small', () => this.closeModal()));
      }
    }
  }

  addTaskMarker(key: string, text: string, onClick: (key: string) => void): HTMLButtonElement {
    const b = el('button', 'task3d hidden', text);
    b.type = 'button';
    b.setAttribute('data-task', key);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(key);
    });
    this.labelsRoot.append(b);
    this.taskMarkers[key] = b;
    return b;
  }

  getTaskMarker(key: string): HTMLButtonElement | undefined {
    return this.taskMarkers[key];
  }

  hideAllTaskMarkers(): void {
    for (const key of Object.keys(this.taskMarkers)) {
      this.taskMarkers[key].classList.add('hidden');
    }
  }

  setTaskDone(key: string, done: boolean): void {
    const node = this.taskMarkers[key];
    if (node) node.classList.toggle('done', done);
  }

  setEvaHud(visible: boolean): void {
    this.evaHud.classList.toggle('active', visible);
    this.evaVisor.classList.toggle('active', visible);
    if (!visible) {
      this.evaJoyKnob.style.transform = 'translate(-50%, -50%)';
      this.hideRepairProgress();
    }
  }

  setEvaProgress(done: number, total: number): void {
    this.evaProgressEl.textContent = `已完成 ${done} / ${total}`;
  }

  updateEvaTaskList(doneIds: string[]): void {
    this.evaTaskListEl.replaceChildren();
    this.evaTaskListEl.append(el('div', 'eva-tasks-title', '舱外维修任务'));
    for (const t of EVA_TASKS) {
      const done = doneIds.indexOf(t.id) !== -1;
      const row = el('div', done ? 'eva-task done' : 'eva-task');
      row.append(el('span', 'eva-task-dot'), el('span', 'eva-task-name', t.name));
      this.evaTaskListEl.append(row);
    }
  }

  setEvaTaskInfo(def: EvaTaskDef, done: boolean): void {
    this.evaTaskCard.replaceChildren();
    const head = el('div', 'info-head');
    const wrap = el('div', 'info-title-wrap');
    wrap.append(
      el('h2', 'modal-title', def.name),
      el('span', 'info-state', done ? '已完成维修' : '舱外维修任务')
    );
    head.append(wrap, makeButton('关闭', 'btn small', () => this.closeModal()));

    const desc = el('p', 'info-text', def.desc);
    const action = el('div', 'interactive-note');
    action.append(
      el('span', 'tag', done ? '已修复' : '维修操作'),
      el('span', 'interactive-text', done ? '该设备已经恢复正常工作。' : def.action)
    );
    const factTitle = sectionTitle('小知识');
    const fact = el('p', 'info-text', def.fact);

    const actions = el('div', 'modal-actions');
    if (!done) {
      actions.append(makeButton('开始维修', 'btn primary', () => this.handlers.onStartRepair(def.id)));
      actions.append(makeButton('取消', 'btn', () => this.closeModal()));
    } else {
      actions.append(makeButton('关闭', 'btn primary', () => this.closeModal()));
    }
    this.evaTaskCard.append(head, desc, action, factTitle, fact, actions);
  }

  showRepairProgress(name: string): void {
    this.repairLabel.textContent = `正在维修：${name}`;
    this.repairFill.style.width = '0%';
    this.repairPanel.classList.add('active');
  }

  setRepairProgress(p: number): void {
    const clamped = Math.max(0, Math.min(1, p));
    this.repairFill.style.width = `${Math.round(clamped * 100)}%`;
  }

  hideRepairProgress(): void {
    this.repairPanel.classList.remove('active');
  }

  addLabel(id: string, text: string, onClick: (id: string) => void): HTMLButtonElement {
    const b = el('button', 'label3d hidden', text);
    b.type = 'button';
    b.setAttribute('data-module', id);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(id);
    });
    this.labelsRoot.append(b);
    this.labels[id] = b;
    return b;
  }

  getLabel(id: string): HTMLButtonElement | undefined {
    return this.labels[id];
  }

  hideAllLabels(): void {
    for (const id of Object.keys(this.labels)) {
      this.labels[id].classList.add('hidden');
    }
  }

  setLabelViewed(id: string, viewed: boolean): void {
    const node = this.labels[id];
    if (node) node.classList.toggle('viewed', viewed);
  }

  hideLoading(): void {
    this.loadingScreen.classList.remove('active');
  }

  showScreen(name: ScreenName | null): void {
    for (const key of SCREEN_KEYS) {
      const s = this.screens[key];
      s.classList.remove('active');
      s.setAttribute('aria-hidden', 'true');
    }
    if (!name) return;
    const target = this.screens[name];
    if (target) {
      target.classList.add('active');
      target.setAttribute('aria-hidden', 'false');
    }
  }

  isModalOpen(): boolean {
    for (const key of SCREEN_KEYS) {
      if (this.screens[key].classList.contains('active')) return true;
    }
    return false;
  }

  private currentScreen(): ScreenName | null {
    for (const key of SCREEN_KEYS) {
      if (this.screens[key].classList.contains('active')) return key;
    }
    return null;
  }

  openModal(name: 'info' | 'help' | 'settings' | 'confirm' | 'legacy' | 'hotspot' | 'evatask' | 'exp'): void {
    const current = this.currentScreen();
    this.modalStack.push(current);
    this.showScreen(name);
  }

  closeModal(): void {
    const back = this.modalStack.length > 0 ? this.modalStack.pop() : undefined;
    this.showScreen(back === undefined ? null : back);
  }

  resetScreen(name: ScreenName | null): void {
    this.modalStack = [];
    this.showScreen(name);
  }

  setHudVisible(visible: boolean): void {
    this.hud.classList.toggle('active', visible);
  }

  setInfo(info: ModuleInfo, viewed: boolean): void {
    this.infoCard.replaceChildren();

    const head = el('div', 'info-head');
    const titleWrap = el('div', 'info-title-wrap');
    const name = el('h2', 'modal-title', info.name);
    const state = el('span', 'info-state', viewed ? '已了解' : '首次了解');
    titleWrap.append(name, state);
    const closeBtn = makeButton('关闭', 'btn small', () => this.closeModal());
    head.append(titleWrap, closeBtn);

    const tags = el('div', 'tag-row');
    tags.append(el('span', 'tag', info.dims), el('span', 'tag', info.mass));

    const partsTitle = sectionTitle('结构组成');
    const parts = el('p', 'info-text', info.parts);
    const roleTitle = sectionTitle('主要功能');
    const role = el('p', 'info-text', info.role);
    const factsTitle = sectionTitle('小知识');
    const list = el('ul', 'fact-list');
    for (const fact of info.facts) {
      list.append(el('li', '', fact));
    }

    const actions = el('div', 'modal-actions');
    if (info.id === 'core' || info.id === 'wentian' || info.id === 'mengtian') {
      actions.append(makeButton('进入舱内参观', 'btn primary', () => this.handlers.onEnterInterior(info.id)));
      actions.append(makeButton('关闭', 'btn', () => this.closeModal()));
    } else {
      actions.append(makeButton('知道了', 'btn primary', () => this.closeModal()));
    }

    this.infoCard.append(head, tags, partsTitle, parts, roleTitle, role, factsTitle, list, actions);
  }

  setProgress(viewed: number, total: number): void {
    this.progressEl.textContent = `已了解 ${viewed} / ${total}`;
  }

  setContinueVisible(visible: boolean, done: number, total: number): void {
    this.btnContinue.classList.toggle('hidden', !visible);
    if (visible) {
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      this.btnContinue.textContent = `继续探索（探索进度 ${pct}%）`;
    }
  }

  setHomeProgress(visible: boolean, done: number, total: number, detail: string): void {
    this.homeProgressEl.classList.toggle('hidden', !visible);
    if (!visible) return;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    this.homeProgressPct.textContent = `${pct}%`;
    this.homeProgressFill.style.width = `${pct}%`;
    this.homeProgressDetail.textContent = detail;
  }

  setSettingsProgress(text: string): void {
    this.settingsProgressEl.textContent = text;
  }

  setInteriorExpProgress(done: number, total: number): void {
    this.interiorExpEl.textContent = `互动体验 ${done} / ${total}`;
  }

  setCaption(text: string | null): void {
    if (text === null) {
      this.caption.classList.remove('show');
      this.caption.textContent = '';
      this.hud.classList.remove('assembling');
      return;
    }
    this.caption.textContent = text;
    this.caption.classList.add('show');
    this.hud.classList.add('assembling');
  }

  setToggle(button: HTMLButtonElement, on: boolean): void {
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  setSound(on: boolean): void {
    this.btnSound.textContent = on ? '音效：开' : '音效：关';
    this.setToggle(this.btnSound, on);
  }

  showToast(msg: string): void {
    this.toast.textContent = msg;
    this.toast.classList.add('show');
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast.classList.remove('show');
    }, 2400);
  }

  showLegacyNotice(): void {
    this.openModal('legacy');
  }

  showConfirm(title: string, message: string, onOk: () => void, onCancel: () => void): void {
    this.confirmTitle.textContent = title;
    this.confirmMsg.textContent = message;
    this.pendingConfirm = { ok: onOk, cancel: onCancel };
    this.openModal('confirm');
  }

  showFallback(): void {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    const box = el('div', 'fallback');
    box.append(el('h1', 'fallback-title', '天宫穷游记'));
    box.append(el('p', 'fallback-text', '当前设备无法显示三维画面，以下为空间站结构简介：'));
    const list = el('div', 'fallback-list');
    for (const m of MODULES) {
      const item = el('div', 'fallback-item');
      item.append(el('div', 'fallback-name', m.name), el('div', 'fallback-desc', `${m.dims} · ${m.mass}`), el('div', 'fallback-desc', m.role));
      list.append(item);
    }
    box.append(list);
    document.body.append(box);
  }

  showContextLost(): void {
    const box = el('div', 'fallback');
    box.append(el('h1', 'fallback-title', '画面暂时中断'));
    box.append(el('p', 'fallback-text', '三维画面出现异常，请退出后重新打开体验。'));
    document.body.append(box);
  }
}
