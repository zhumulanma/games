import * as THREE from 'three';
import { MODULES, MODULE_MAP, TOTAL_MODULES } from './data';
import { buildStation, StationBuild } from './station';
import { buildEnvironment, EnvironmentHandle } from './environment';
import { OrbitCamera } from './controls';
import { UI, UIHandlers } from './ui';
import { INTERIOR_MODULES, HotspotDef } from './interiorData';
import { buildInterior, InteriorBuild, InteriorController } from './interior';
import { ViewingMode, ViewTarget, ViewPerspective } from './viewing';
import { EVA_TASKS, EVA_TASK_MAP } from './evaData';
import { EvaMode } from './eva';
import { EXP_BY_HOTSPOT, EXP_TITLES, createExperience, ExperienceRuntime } from './experiences';
import {
  AudioEngine,
  loadState,
  saveState,
  SaveState,
  initPlatform,
  triggerFavorite,
  triggerFollow,
  triggerShare,
  OpenCallbacks
} from './platform';

interface AssemblyStage {
  id: string;
  from: THREE.Vector3;
  caption: string;
  duration: number;
  hold: number;
}

function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) {
    return false;
  }
}

function showFatal(): void {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
  const box = document.createElement('div');
  box.className = 'fallback';
  const h = document.createElement('h1');
  h.className = 'fallback-title';
  h.textContent = '天宫穷游记';
  const p = document.createElement('p');
  p.className = 'fallback-text';
  p.textContent = '页面加载遇到问题，请关闭后重新打开体验。';
  box.append(h, p);
  document.body.append(box);
}

const STAGES: AssemblyStage[] = [
  { id: 'core', from: new THREE.Vector3(0, 0, 0), caption: '天和核心舱率先入轨，空间站有了“智慧大脑”', duration: 0, hold: 2.4 },
  { id: 'wentian', from: new THREE.Vector3(46, 0, 0), caption: '问天实验舱对接节点舱侧向停泊口', duration: 2.2, hold: 0 },
  { id: 'mengtian', from: new THREE.Vector3(-46, 0, 0), caption: '梦天实验舱对接另一侧，三舱构型形成', duration: 2.2, hold: 0 },
  { id: 'shenzhou', from: new THREE.Vector3(0, 0, 36), caption: '神舟载人飞船对接节点舱前向对接口', duration: 1.8, hold: 0 },
  { id: 'tianzhou', from: new THREE.Vector3(0, 0, -36), caption: '天舟货运飞船对接核心舱后向对接口', duration: 1.8, hold: 0 }
];

function boot(): void {
  const audio = new AudioEngine();
  let state: SaveState = loadState();
  audio.enabled = state.sound;

  let ui: UI;

  const callbacks: OpenCallbacks = {
    onSuccess: (msg: string) => {
      audio.play('success');
      ui.showToast(msg);
    },
    onTip: (msg: string) => {
      audio.play('click');
      ui.showToast(msg);
    },
    onLegacy: () => {
      ui.showLegacyNotice();
    }
  };

  const handlers: UIHandlers = {
    onStart: () => {
      audio.unlock();
      audio.play('whoosh');
      enterExterior();
    },
    onContinue: () => {
      audio.unlock();
      audio.play('whoosh');
      enterExterior();
    },
    onHelp: () => {
      audio.play('click');
      ui.openModal('help');
    },
    onSettings: () => {
      audio.play('click');
      ui.openModal('settings');
    },
    onBackHome: () => {
      audio.play('click');
      goHome();
    },
    onHudSettings: () => {
      audio.play('click');
      ui.openModal('settings');
    },
    onAutoRotate: () => toggleAutoRotate(),
    onLabels: () => toggleLabels(),
    onExplode: () => toggleExplode(),
    onAssembly: () => startAssembly(),
    onResetView: () => resetView(),
    onSoundToggle: () => toggleSound(),
    onResetProgress: () => askResetProgress(),
    onFavorite: () => {
      audio.play('click');
      triggerFavorite(callbacks);
    },
    onFollow: () => {
      audio.play('click');
      triggerFollow(callbacks);
    },
    onShare: () => {
      audio.play('click');
      triggerShare('from=share', callbacks);
    },
    onLabelClick: (id: string) => openInfo(id),
    onEnterInterior: (id: string) => {
      audio.play('whoosh');
      enterInterior(id, false);
    },
    onHudEnterInterior: () => {
      audio.unlock();
      audio.play('whoosh');
      enterInterior('core', false);
    },
    onInteriorBack: () => {
      audio.play('click');
      enterExterior();
    },
    onSwitchModule: (id: string) => {
      if (mode !== 'interior' || id === currentModule) return;
      audio.play('whoosh');
      enterInterior(id, false);
    },
    onHotspotClick: (key: string) => openHotspot(key),
    onHudViewing: () => {
      audio.unlock();
      audio.play('open');
      enterViewing('eva', 'earth');
    },
    onExitViewing: () => {
      audio.play('close');
      exitViewing();
    },
    onViewTarget: (t: ViewTarget) => {
      viewing.setTarget(t);
      ui.setViewingSelection(viewing.state.target, viewing.state.perspective, viewing.state.timeScale);
      audio.play('click');
    },
    onViewTime: (s: number) => {
      viewing.setTimeScale(s);
      ui.setViewingSelection(viewing.state.target, viewing.state.perspective, viewing.state.timeScale);
      audio.play('click');
    },
    onViewPerspective: (p: ViewPerspective) => {
      viewing.setPerspective(p);
      ui.setViewingSelection(viewing.state.target, viewing.state.perspective, viewing.state.timeScale);
      audio.play('click');
    },
    onJoystick: (x: number, y: number) => {
      interiorCtl.setJoystick(x, y);
    },
    onEvaStart: () => {
      audio.unlock();
      audio.play('whoosh');
      enterEva();
    },
    onEvaBack: () => {
      audio.play('click');
      exitEva();
    },
    onTaskMarkerClick: (id: string) => openEvaTask(id),
    onStartRepair: (id: string) => startRepair(id),
    onHotspotAction: (key: string) => handleHotspotAction(key),
    onExpAction: (id: string) => handleExpAction(id)
  };

  ui = new UI(handlers);

  if (!hasWebGL()) {
    console.error('WebGL 不可用');
    ui.showFallback();
    return;
  }

  const stage = document.getElementById('stage') as HTMLElement;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03060f);

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 9000);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch (e) {
    console.error('渲染器初始化失败', e);
    ui.showFallback();
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  stage.append(renderer.domElement);

  renderer.domElement.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    ui.showContextLost();
  });

  scene.add(camera);

  const env: EnvironmentHandle = buildEnvironment(scene, renderer);
  const station: StationBuild = buildStation(env.envMap);
  scene.add(station.root);

  const interior: InteriorBuild = buildInterior();
  scene.add(interior.root);
  const interiorCtl = new InteriorController(camera, renderer.domElement);
  const viewing = new ViewingMode(camera, env, station.root, renderer.domElement);
  const eva = new EvaMode(camera, renderer.domElement, {
    onRepairProgress: (id: string, p: number) => {
      ui.setRepairProgress(p);
    },
    onRepairDone: (id: string) => handleRepairDone(id)
  });
  scene.add(eva.root);

  const controls = new OrbitCamera(camera, renderer.domElement);
  controls.setPreset('home');

  let mode: 'home' | 'exterior' | 'interior' | 'viewing' | 'eva' = 'home';
  let prevMode: 'exterior' | 'interior' = 'exterior';
  let currentModule = 'core';
  let labelsOn = false;
  let exploded = false;
  let explodeT = 0;
  let assemblyActive = false;
  let assemblyStage = -1;
  let assemblyTime = 0;
  let viewUiTimer = 0;
  let activeExp: ExperienceRuntime | null = null;
  let activeExpId = '';
  let expRecorded = false;

  for (const m of MODULES) {
    ui.addLabel(m.id, m.name, (id: string) => openInfo(id));
  }
  for (const m of INTERIOR_MODULES) {
    for (const hs of m.hotspots) {
      ui.addHotspot(m.id + '.' + hs.id, hs.name, hs.kind === 'view', (key: string) => openHotspot(key));
    }
  }
  for (const t of EVA_TASKS) {
    ui.addTaskMarker(t.id, t.name, (id: string) => openEvaTask(id));
  }

  function countSpots(moduleId: string): number {
    const mod = interior.modules[moduleId];
    if (!mod) return 0;
    let n = 0;
    for (const hs of mod.def.hotspots) {
      if (hs.kind === 'view') continue;
      if (state.spots.indexOf(moduleId + '.' + hs.id) !== -1) n++;
    }
    return n;
  }

  function totalSpots(moduleId: string): number {
    const mod = interior.modules[moduleId];
    if (!mod) return 0;
    let n = 0;
    for (const hs of mod.def.hotspots) {
      if (hs.kind !== 'view') n++;
    }
    return n;
  }

  function updateInteriorProgress(): void {
    ui.setInteriorProgress(countSpots(currentModule), totalSpots(currentModule));
  }

  const TOTAL_EXPS = Object.keys(EXP_TITLES).length;
  let totalSpotsAll = 0;
  for (const m of INTERIOR_MODULES) {
    for (const hs of m.hotspots) {
      if (hs.kind !== 'view') totalSpotsAll++;
    }
  }
  const TOTAL_ALL = TOTAL_MODULES + totalSpotsAll + TOTAL_EXPS + EVA_TASKS.length;
  let allDoneShown = true;

  function progressCounts(): { viewed: number; spots: number; exps: number; tasks: number; done: number } {
    const viewed = state.viewed.length;
    const spots = state.spots.length;
    const exps = state.exps.filter((id) => EXP_TITLES[id] !== undefined).length;
    const tasks = state.tasks.length;
    return { viewed, spots, exps, tasks, done: viewed + spots + exps + tasks };
  }

  function updateProgressUI(): void {
    const c = progressCounts();
    ui.setProgress(c.viewed, TOTAL_MODULES);
    const any = state.visited || c.done > 0;
    ui.setContinueVisible(any, c.done, TOTAL_ALL);
    ui.setHomeProgress(
      any,
      c.done,
      TOTAL_ALL,
      `舱段 ${c.viewed}/${TOTAL_MODULES} · 舱内热点 ${c.spots}/${totalSpotsAll} · 互动体验 ${c.exps}/${TOTAL_EXPS} · 舱外维修 ${c.tasks}/${EVA_TASKS.length}`
    );
    ui.setSettingsProgress(
      `舱段 ${c.viewed}/${TOTAL_MODULES} · 热点 ${c.spots}/${totalSpotsAll} · 体验 ${c.exps}/${TOTAL_EXPS} · 维修 ${c.tasks}/${EVA_TASKS.length}`
    );
    ui.setInteriorExpProgress(c.exps, TOTAL_EXPS);
    if (c.done >= TOTAL_ALL && !allDoneShown) {
      allDoneShown = true;
      audio.play('success');
      ui.showToast('空间站探索全部完成，太棒了');
    }
    for (const m of MODULES) {
      ui.setLabelViewed(m.id, state.viewed.indexOf(m.id) !== -1);
    }
    for (const m of INTERIOR_MODULES) {
      for (const hs of m.hotspots) {
        if (hs.kind === 'view') continue;
        const key = m.id + '.' + hs.id;
        ui.setHotspotViewed(key, state.spots.indexOf(key) !== -1);
      }
    }
    for (const t of EVA_TASKS) {
      ui.setTaskDone(t.id, state.tasks.indexOf(t.id) !== -1);
    }
    ui.setEvaProgress(state.tasks.length, EVA_TASKS.length);
    ui.updateEvaTaskList(state.tasks);
    if (mode === 'interior') updateInteriorProgress();
  }

  function openInfo(id: string): void {
    if (mode !== 'exterior' || assemblyActive) return;
    const info = MODULE_MAP[id];
    if (!info) return;
    const first = state.viewed.indexOf(id) === -1;
    if (first) {
      state.viewed.push(id);
      saveState(state);
      updateProgressUI();
    }
    audio.play('open');
    ui.setInfo(info, true);
    ui.openModal('info');
  }

  function resetStationPose(): void {
    if (assemblyActive) cancelAssembly();
    exploded = false;
    explodeT = 0;
    ui.setToggle(ui.btnExplode, false);
    for (const m of MODULES) {
      const g = station.groups[m.id];
      g.visible = true;
      g.position.copy(station.docked[m.id]);
    }
  }

  function enterExterior(): void {
    viewing.exit();
    eva.exit();
    interiorCtl.deactivate();
    resetStationPose();
    mode = 'exterior';
    prevMode = 'exterior';
    interior.root.visible = false;
    station.root.visible = true;
    controls.enabled = true;
    camera.fov = 45;
    camera.updateProjectionMatrix();
    env.setLightLevel(1);
    env.timeScale = 1;
    ui.hideAllHotspots();
    ui.hideAllTaskMarkers();
    ui.setInteriorHud(false);
    ui.setViewingHud(false);
    ui.setEvaHud(false);
    ui.resetScreen(null);
    ui.setHudVisible(true);
    controls.setPreset('exterior');
    labelsOn = true;
    ui.setToggle(ui.btnLabels, true);
    ui.setToggle(ui.btnAutoRotate, controls.autoRotate);
    ui.setToggle(ui.btnExplode, false);
    state.visited = true;
    saveState(state);
    updateProgressUI();
  }

  function goHome(): void {
    viewing.exit();
    eva.exit();
    interiorCtl.deactivate();
    mode = 'home';
    cancelAssembly();
    exploded = false;
    explodeT = 0;
    interior.root.visible = false;
    station.root.visible = true;
    controls.enabled = true;
    camera.fov = 45;
    camera.updateProjectionMatrix();
    env.setLightLevel(1);
    env.timeScale = 1;
    ui.setToggle(ui.btnExplode, false);
    labelsOn = false;
    ui.hideAllLabels();
    ui.hideAllHotspots();
    ui.hideAllTaskMarkers();
    ui.setInteriorHud(false);
    ui.setViewingHud(false);
    ui.setEvaHud(false);
    ui.setHudVisible(false);
    ui.resetScreen('home');
    controls.setPreset('home');
    updateProgressUI();
  }

  function enterInterior(id: string, keepPos: boolean): void {
    const mod = interior.modules[id];
    if (!mod) return;
    resetStationPose();
    viewing.exit();
    eva.exit();
    mode = 'interior';
    currentModule = id;
    controls.enabled = false;
    station.root.visible = false;
    interior.root.visible = true;
    env.setLightLevel(0.55);
    env.timeScale = 1;
    for (const key of Object.keys(interior.modules)) {
      interior.modules[key].group.visible = key === id;
    }
    camera.fov = 70;
    camera.updateProjectionMatrix();
    labelsOn = false;
    ui.hideAllLabels();
    ui.hideAllTaskMarkers();
    ui.setToggle(ui.btnLabels, false);
    ui.setHudVisible(false);
    ui.setViewingHud(false);
    ui.setEvaHud(false);
    ui.resetScreen(null);
    ui.setInteriorHud(true);
    ui.setInteriorModule(mod.def, countSpots(id), totalSpots(id));
    ui.setInteriorTab(id);
    ui.flash();
    if (keepPos && interiorCtl.moduleId === id) interiorCtl.resume();
    else interiorCtl.enter(mod);
    audio.play('whoosh');
  }

  function enterViewing(perspective: ViewPerspective, target: ViewTarget): void {
    prevMode = mode === 'interior' ? 'interior' : 'exterior';
    resetStationPose();
    mode = 'viewing';
    eva.exit();
    interiorCtl.deactivate();
    controls.enabled = false;
    interior.root.visible = false;
    labelsOn = false;
    ui.hideAllLabels();
    ui.hideAllHotspots();
    ui.hideAllTaskMarkers();
    ui.setToggle(ui.btnLabels, false);
    ui.setHudVisible(false);
    ui.setInteriorHud(false);
    ui.setEvaHud(false);
    ui.resetScreen(null);
    ui.setViewingHud(true);
    camera.fov = 62;
    camera.updateProjectionMatrix();
    viewing.enter(perspective, target);
    ui.setViewingSelection(viewing.state.target, viewing.state.perspective, viewing.state.timeScale);
    ui.setViewingData(true, 0, 0, 0, viewing.simTimeText());
    ui.flash();
    audio.play('open');
  }

  function exitViewing(): void {
    viewing.exit();
    if (prevMode === 'interior') {
      enterInterior(currentModule, true);
    } else {
      enterExterior();
    }
  }

  function enterEva(): void {
    prevMode = mode === 'interior' ? 'interior' : 'exterior';
    resetStationPose();
    viewing.exit();
    interiorCtl.deactivate();
    mode = 'eva';
    controls.enabled = false;
    interior.root.visible = false;
    station.root.visible = true;
    env.setLightLevel(1);
    env.timeScale = 1;
    camera.fov = 68;
    camera.updateProjectionMatrix();
    labelsOn = false;
    ui.hideAllLabels();
    ui.hideAllHotspots();
    ui.setToggle(ui.btnLabels, false);
    ui.setHudVisible(false);
    ui.setInteriorHud(false);
    ui.setViewingHud(false);
    ui.resetScreen(null);
    ui.setEvaHud(true);
    ui.setEvaProgress(state.tasks.length, EVA_TASKS.length);
    ui.updateEvaTaskList(state.tasks);
    for (const t of EVA_TASKS) {
      ui.setTaskDone(t.id, state.tasks.indexOf(t.id) !== -1);
    }
    eva.enter(state.tasks);
    ui.flash();
    audio.play('whoosh');
  }

  function exitEva(): void {
    eva.exit();
    if (prevMode === 'interior') {
      enterInterior(currentModule, true);
    } else {
      enterExterior();
    }
  }

  function openEvaTask(id: string): void {
    if (mode !== 'eva') return;
    const def = EVA_TASK_MAP[id];
    if (!def) return;
    const done = state.tasks.indexOf(id) !== -1;
    if (!done && eva.distanceTo(id) > 4.8) {
      audio.play('click');
      ui.showToast('请飞近设备后再进行维修');
      return;
    }
    audio.play('open');
    ui.setEvaTaskInfo(def, done);
    ui.openModal('evatask');
  }

  function startRepair(id: string): void {
    if (mode !== 'eva') return;
    const def = EVA_TASK_MAP[id];
    if (!def) return;
    if (state.tasks.indexOf(id) !== -1) return;
    if (!eva.startRepair(id)) {
      ui.showToast('请飞近设备后再进行维修');
      return;
    }
    ui.closeModal();
    ui.showRepairProgress(def.name);
    audio.play('click');
  }

  function handleRepairDone(id: string): void {
    const def = EVA_TASK_MAP[id];
    if (!def) return;
    if (state.tasks.indexOf(id) === -1) {
      state.tasks.push(id);
      saveState(state);
    }
    ui.hideRepairProgress();
    ui.setEvaProgress(state.tasks.length, EVA_TASKS.length);
    ui.updateEvaTaskList(state.tasks);
    ui.setTaskDone(id, true);
    audio.play('success');
    if (state.tasks.length >= EVA_TASKS.length) {
      ui.showToast('全部舱外维修任务完成，空间站状态良好');
    } else {
      ui.showToast('维修完成：' + def.name);
    }
  }

  function openHotspot(key: string): void {
    if (mode !== 'interior') return;
    const dot = key.indexOf('.');
    if (dot === -1) return;
    const mid = key.slice(0, dot);
    const hid = key.slice(dot + 1);
    if (mid !== currentModule) return;
    const mod = interior.modules[mid];
    if (!mod) return;
    let hs: HotspotDef | null = null;
    for (const h of mod.def.hotspots) {
      if (h.id === hid) hs = h;
    }
    if (!hs) return;
    if (hs.kind === 'view') {
      enterViewing('porthole', 'earth');
      return;
    }
    const first = state.spots.indexOf(key) === -1;
    if (first) {
      state.spots.push(key);
      saveState(state);
      ui.setHotspotViewed(key, true);
      updateInteriorProgress();
      if (countSpots(mid) >= totalSpots(mid)) {
        audio.play('success');
        ui.showToast('本舱段热点已全部发现');
      }
    }
    audio.play('open');
    const expId = EXP_BY_HOTSPOT[key] || '';
    const expAvailable = expId !== '';
    const expDone = expId !== '' && state.exps.indexOf(expId) !== -1;
    ui.setHotspotInfo(hs, mod.def.name, true, mid === 'wentian' && hs.id === 'airlock', expAvailable, expDone, key);
    ui.openModal('hotspot');
  }

  function handleHotspotAction(key: string): void {
    if (mode !== 'interior') return;
    if (key === 'wentian.airlock') {
      audio.unlock();
      audio.play('whoosh');
      enterEva();
      return;
    }
    openExperience(key);
  }

  function openExperience(key: string): void {
    const expId = EXP_BY_HOTSPOT[key];
    if (!expId) return;
    const rt = createExperience(expId);
    if (!rt) return;
    activeExp = rt;
    activeExpId = expId;
    expRecorded = state.exps.indexOf(expId) !== -1;
    ui.closeModal();
    ui.setupExp(rt.title || EXP_TITLES[expId] || '互动体验');
    ui.openModal('exp');
    ui.renderExp(rt.state);
    audio.play('open');
  }

  function handleExpAction(id: string): void {
    if (!activeExp) return;
    activeExp.onAction(id);
    audio.play('click');
    ui.renderExp(activeExp.state);
  }

  function updateExperience(dt: number): void {
    if (!ui.isExpOpen()) {
      if (activeExp) {
        activeExp = null;
        activeExpId = '';
        expRecorded = false;
      }
      return;
    }
    if (!activeExp) return;
    activeExp.update(dt);
    ui.renderExp(activeExp.state);
    if (activeExp.state.done && !expRecorded && activeExpId) {
      expRecorded = true;
      if (state.exps.indexOf(activeExpId) === -1) {
        state.exps.push(activeExpId);
        saveState(state);
        audio.play('success');
        const expCount = state.exps.filter((id) => EXP_TITLES[id] !== undefined).length;
        if (expCount >= TOTAL_EXPS) {
          ui.showToast('全部舱内互动体验已完成');
        } else {
          ui.showToast(`体验完成：${activeExp.state.title || EXP_TITLES[activeExpId] || '互动体验'}`);
        }
        updateProgressUI();
      }
    }
  }

  function toggleAutoRotate(): void {
    controls.autoRotate = !controls.autoRotate;
    ui.setToggle(ui.btnAutoRotate, controls.autoRotate);
    audio.play('click');
  }

  function toggleLabels(): void {
    if (assemblyActive) {
      ui.showToast('组装演示结束后可查看标注');
      return;
    }
    labelsOn = !labelsOn;
    ui.setToggle(ui.btnLabels, labelsOn);
    if (!labelsOn) ui.hideAllLabels();
    audio.play('click');
  }

  function toggleExplode(): void {
    if (assemblyActive) {
      ui.showToast('请等待组装演示结束');
      return;
    }
    exploded = !exploded;
    ui.setToggle(ui.btnExplode, exploded);
    audio.play('click');
  }

  function resetView(): void {
    controls.setPreset('exterior');
    audio.play('click');
    ui.showToast('视角已重置');
  }

  function startAssembly(): void {
    if (mode !== 'exterior') return;
    audio.play('click');
    ui.resetScreen(null);
    exploded = false;
    explodeT = 0;
    ui.setToggle(ui.btnExplode, false);
    labelsOn = false;
    ui.hideAllLabels();
    ui.setToggle(ui.btnLabels, false);
    controls.setPreset('exterior');

    for (const s of STAGES) {
      const g = station.groups[s.id];
      if (s.id === 'core') {
        g.visible = true;
        g.position.copy(station.docked.core);
      } else {
        g.visible = false;
        g.position.copy(station.docked[s.id]).add(s.from);
      }
    }
    assemblyActive = true;
    assemblyStage = 0;
    assemblyTime = 0;
    ui.setCaption(STAGES[0].caption);
  }

  function cancelAssembly(): void {
    if (!assemblyActive) return;
    assemblyActive = false;
    assemblyStage = -1;
    assemblyTime = 0;
    ui.setCaption(null);
    for (const m of MODULES) {
      const g = station.groups[m.id];
      g.visible = true;
      g.position.copy(station.docked[m.id]);
    }
    if (mode === 'exterior') {
      labelsOn = true;
      ui.setToggle(ui.btnLabels, true);
    }
  }

  function nextAssemblyStage(): void {
    assemblyStage += 1;
    assemblyTime = 0;
    if (assemblyStage >= STAGES.length) {
      assemblyActive = false;
      ui.setCaption(null);
      for (const m of MODULES) {
        const g = station.groups[m.id];
        g.visible = true;
        g.position.copy(station.docked[m.id]);
      }
      if (mode === 'exterior') {
        labelsOn = true;
        ui.setToggle(ui.btnLabels, true);
      }
      audio.play('success');
      ui.showToast('空间站构型组装完成');
      return;
    }
    const st = STAGES[assemblyStage];
    if (st.id !== 'core') {
      const g = station.groups[st.id];
      g.visible = true;
      g.position.copy(station.docked[st.id]).add(st.from);
    }
    ui.setCaption(st.caption);
    audio.play('whoosh');
  }

  function updateAssembly(dt: number): void {
    if (!assemblyActive) return;
    const st = STAGES[assemblyStage];
    assemblyTime += dt;
    if (st.id === 'core') {
      if (assemblyTime >= st.hold) nextAssemblyStage();
      return;
    }
    const g = station.groups[st.id];
    g.visible = true;
    const t = clamp(assemblyTime / st.duration, 0, 1);
    const e = ease(t);
    const from = station.docked[st.id].clone().add(st.from);
    g.position.lerpVectors(from, station.docked[st.id], e);
    if (t >= 1) {
      g.position.copy(station.docked[st.id]);
      audio.play('dock');
      nextAssemblyStage();
    }
  }

  function updateExplode(dt: number): void {
    if (assemblyActive) return;
    const target = exploded ? 1 : 0;
    const speed = 1.8;
    if (explodeT < target) explodeT = Math.min(target, explodeT + dt * speed);
    else if (explodeT > target) explodeT = Math.max(target, explodeT - dt * speed);
    const e = ease(explodeT);
    for (const m of MODULES) {
      const g = station.groups[m.id];
      g.position.copy(station.docked[m.id]).addScaledVector(station.explodeOffset[m.id], e);
    }
  }

  const tmpVec = new THREE.Vector3();
  function updateLabels(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const show = mode === 'exterior' && labelsOn && !assemblyActive;
    for (const m of MODULES) {
      const node = ui.getLabel(m.id);
      if (!node) continue;
      if (!show) {
        node.classList.add('hidden');
        continue;
      }
      const g = station.groups[m.id];
      if (!g.visible) {
        node.classList.add('hidden');
        continue;
      }
      tmpVec.copy(station.labelLocal[m.id]);
      g.localToWorld(tmpVec);
      tmpVec.project(camera);
      const inView = tmpVec.z > -1 && tmpVec.z < 1 && tmpVec.x > -1.05 && tmpVec.x < 1.05 && tmpVec.y > -1.12 && tmpVec.y < 1.12;
      if (!inView) {
        node.classList.add('hidden');
        continue;
      }
      const x = (tmpVec.x * 0.5 + 0.5) * width;
      const y = (-tmpVec.y * 0.5 + 0.5) * height;
      node.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      node.classList.remove('hidden');
    }
  }

  const hotVec = new THREE.Vector3();
  const hotTo = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  function updateHotspots(): void {
    if (mode !== 'interior') return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.getWorldDirection(camDir);
    for (const m of INTERIOR_MODULES) {
      for (const hs of m.hotspots) {
        const key = m.id + '.' + hs.id;
        const node = ui.getHotspot(key);
        if (!node) continue;
        if (m.id !== currentModule) {
          node.classList.add('hidden');
          continue;
        }
        hotVec.set(hs.pos[0], hs.pos[1], hs.pos[2]);
        hotTo.copy(hotVec).sub(camera.position);
        const dist = hotTo.length();
        const inFront = hotTo.dot(camDir) > 0.1;
        hotVec.project(camera);
        const inView =
          hotVec.z > -1 && hotVec.z < 1 && hotVec.x > -1.02 && hotVec.x < 1.02 && hotVec.y > -1.06 && hotVec.y < 1.06;
        if (!inFront || !inView || dist > 6.2) {
          node.classList.add('hidden');
          continue;
        }
        const x = (hotVec.x * 0.5 + 0.5) * width;
        const y = (-hotVec.y * 0.5 + 0.5) * height;
        node.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        node.classList.remove('hidden');
      }
    }
  }

  const taskVec = new THREE.Vector3();
  const taskTo = new THREE.Vector3();
  function updateEvaMarkers(): void {
    if (mode !== 'eva') return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.getWorldDirection(camDir);
    for (const t of EVA_TASKS) {
      const node = ui.getTaskMarker(t.id);
      if (!node) continue;
      taskVec.set(t.pos[0], t.pos[1], t.pos[2]);
      taskTo.copy(taskVec).sub(camera.position);
      const dist = taskTo.length();
      const inFront = taskTo.dot(camDir) > 0.1;
      taskVec.project(camera);
      const inView =
        taskVec.z > -1 && taskVec.z < 1 && taskVec.x > -1.02 && taskVec.x < 1.02 && taskVec.y > -1.06 && taskVec.y < 1.06;
      if (!inFront || !inView || dist > 34) {
        node.classList.add('hidden');
        continue;
      }
      const x = (taskVec.x * 0.5 + 0.5) * width;
      const y = (-taskVec.y * 0.5 + 0.5) * height;
      node.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      node.classList.remove('hidden');
    }
  }

  function toggleSound(): void {
    state.sound = !state.sound;
    audio.enabled = state.sound;
    saveState(state);
    ui.setSound(state.sound);
    if (state.sound) audio.play('click');
  }

  function askResetProgress(): void {
    ui.showConfirm(
      '重置探索进度',
      '将清空已了解的舱段、舱内热点、互动体验与舱外维修记录，确定要重置吗？',
      () => {
        state = { viewed: [], spots: [], tasks: [], exps: [], sound: state.sound, visited: false };
        saveState(state);
        allDoneShown = false;
        updateProgressUI();
        audio.play('click');
        ui.showToast('进度已重置');
      },
      () => {
        // 取消后保持当前设置弹层
      }
    );
  }

  // 画布点击拾取舱段
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let downX = 0;
  let downY = 0;
  let downTime = 0;
  let downId = -1;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    audio.unlock();
    downX = e.clientX;
    downY = e.clientY;
    downTime = performance.now();
    downId = e.pointerId;
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    if (e.pointerId !== downId) return;
    downId = -1;
    const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
    if (dist > 9 || performance.now() - downTime > 700) return;
    if (mode !== 'exterior' || assemblyActive || ui.isModalOpen()) return;
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(station.root.children, true);
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      let visible = true;
      while (cur && cur !== station.root) {
        if (!cur.visible) {
          visible = false;
          break;
        }
        cur = cur.parent;
      }
      if (!visible) continue;
      let owner: THREE.Object3D | null = hit.object;
      while (owner && !owner.userData.moduleId) owner = owner.parent;
      if (owner && typeof owner.userData.moduleId === 'string') {
        openInfo(owner.userData.moduleId);
        break;
      }
    }
  });

  function onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    controls.onResize();
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => {
    window.setTimeout(onResize, 220);
  });

  let paused = false;
  let lastTime = performance.now();
  document.addEventListener('visibilitychange', () => {
    paused = document.hidden;
    if (!paused) lastTime = performance.now();
  });

  function frame(now: number): void {
    window.requestAnimationFrame(frame);
    if (paused) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (mode === 'interior') {
      interiorCtl.paused = ui.isModalOpen();
      interiorCtl.update(dt);
    } else if (mode === 'eva') {
      eva.paused = ui.isModalOpen();
      eva.update(dt);
    } else if (mode === 'viewing') {
      viewing.update(dt);
      viewUiTimer += dt;
      if (viewUiTimer > 0.12) {
        viewUiTimer = 0;
        const s = viewing.state;
        ui.setViewingData(s.sunlit, s.orbits, s.sunrise, s.sunset, viewing.simTimeText());
      }
    } else {
      updateAssembly(dt);
      updateExplode(dt);
      controls.update(dt);
    }
    updateExperience(dt);
    env.update(dt);
    station.root.updateMatrixWorld(true);
    updateLabels();
    updateHotspots();
    updateEvaMarkers();
    renderer.render(scene, camera);
  }

  initPlatform(
    () => {
      audio.play('success');
      ui.showToast('收藏成功，感谢支持');
    },
    (msg: string) => {
      ui.showToast(msg);
    },
    () => {
      ui.showToast('欢迎从好友分享进入');
    }
  );

  ui.setSound(state.sound);
  ui.setToggle(ui.btnAutoRotate, controls.autoRotate);
  ui.setToggle(ui.btnLabels, labelsOn);
  ui.setToggle(ui.btnExplode, exploded);
  updateProgressUI();
  allDoneShown = progressCounts().done >= TOTAL_ALL;

  ui.hideLoading();
  ui.resetScreen('home');
  window.requestAnimationFrame(frame);
}

function start(): void {
  try {
    boot();
  } catch (e) {
    console.error('启动失败', e);
    showFatal();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}
