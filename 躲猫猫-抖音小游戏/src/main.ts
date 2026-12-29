/** 必须最先执行：注入小游戏运行时缺失的全局对象 */
import './platform/shim';

import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, getDifficulty, setDifficulty, type Difficulty } from './config';
import { Room } from './scene/room';
import { Controls } from './input/controls';
import { FollowCamera } from './camera/followCamera';
import { GameWorld } from './game/world';
import type { PlayerInput } from './game/player';
import { HUD } from './ui/hud';
import { MenuUI } from './ui/menu';
import { drawText } from './ui/draw';
import { sfx } from './audio/sfx';
import { catVoice } from './audio/catVoice';
import { music } from './audio/music';
import { getAudioMode } from './platform/audio';
import { getSharedRenderView } from './platform/render';
import {
  cancelFrame,
  clearMainScreen,
  getLaunchQuery,
  getMainContext,
  getStorage,
  initMainCanvas,
  now,
  onAppHide,
  onAppShow,
  presentGL,
  requestFrame,
  setStorage,
  viewport,
} from './platform/runtime';
import { TouchRouter } from './platform/touch';

const FIXED_DT = 1 / 60;
const DIFFICULTY_STORAGE_KEY = 'hide_seek_difficulty';

type Mode = 'boot' | 'menu' | 'game';

interface SoloRuntime {
  dispose(): void;
}

const debugState: Record<string, unknown> = {
  screen: 'boot',
  ready: false,
  error: '',
  fps: 0,
  glKind: '',
  audioMode: '',
  rapier: false,
  game: null,
};
(globalThis as any).__HIDE_SEEK_DEBUG__ = debugState;

const router = new TouchRouter();
let menu: MenuUI;
let mode: Mode = 'boot';
let soloRuntime: SoloRuntime | null = null;
let rapierReady = false;
let generation = 0;
let menuRaf = 0;
let menuLoopRunning = false;
let audioUnlocked = false;
let lastDebugWrite = 0;

/** 调试状态探针写入本地存储，供开发者工具 miniapp-execute-js 读取 */
function syncDebugStorage(force = false) {
  const t = now();
  if (!force && t - lastDebugWrite < 300) return;
  lastDebugWrite = t;
  try {
    setStorage('__hide_seek_debug__', JSON.stringify(debugState));
  } catch {
    // ignore
  }
}

function drawLoading(text: string, color = '#cfc9bd') {
  const ctx = getMainContext();
  clearMainScreen('#14141a');
  drawText(ctx, text, viewport.width / 2, viewport.height / 2, {
    size: 14,
    align: 'center',
    color,
  });
}

function disposeScene(scene: THREE.Scene) {
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    try {
      mesh.geometry?.dispose?.();
    } catch {
      // ignore
    }
    const rawMat = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const mat of mats) {
      const anyMat = mat as unknown as Record<string, any>;
      for (const key of ['map', 'alphaMap', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap']) {
        try {
          anyMat[key]?.dispose?.();
        } catch {
          // ignore
        }
      }
      try {
        mat.dispose?.();
      } catch {
        // ignore
      }
    }
  });
}

function cleanupCurrentGame() {
  generation++;
  if (soloRuntime) {
    soloRuntime.dispose();
    soloRuntime = null;
  }
}

function startMenuLoop() {
  if (menuLoopRunning) return;
  menuLoopRunning = true;
  const frame = () => {
    if (!menuLoopRunning) return;
    const ctx = getMainContext();
    clearMainScreen('#14141a');
    menu.render(ctx, viewport.width, viewport.height);
    debugState.screen = 'menu';
    debugState.ready = true;
    debugState.game = null;
    debugState.difficulty = getDifficulty();
    debugState.audioMode = getAudioMode();
    syncDebugStorage();
    menuRaf = requestFrame(frame);
  };
  menuRaf = requestFrame(frame);
}

function stopMenuLoop() {
  menuLoopRunning = false;
  cancelFrame(menuRaf);
}

function showMenu() {
  mode = 'menu';
  stopMenuLoop();
  cleanupCurrentGame();
  menu.show();
  router.handlers = [menu];
  debugState.screen = 'menu';
  debugState.game = null;
  startMenuLoop();
}

async function ensureRapier() {
  if (rapierReady) return;
  console.log('[躲猫猫] 开始初始化 Rapier 物理引擎');
  await RAPIER.init();
  rapierReady = true;
  debugState.rapier = true;
  console.log('[躲猫猫] Rapier 物理引擎初始化完成');
}

/** 单机游戏：渲染到离屏 WebGL 后合成到主 2D 画布 */
async function startSoloGame() {
  stopMenuLoop();
  cleanupCurrentGame();
  mode = 'game';
  const myGeneration = generation;
  drawLoading('正在加载物理引擎…');

  try {
    await ensureRapier();
    if (myGeneration !== generation) return;

    const view = getSharedRenderView();
    const renderer = view.renderer;
    debugState.glKind = view.glKind;

    // ---------- 场景 / 相机 ----------
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x232833);
    scene.fog = new THREE.Fog(0x232833, 24, 52);

    const camera = new THREE.PerspectiveCamera(62, viewport.width / viewport.height, 0.05, 80);
    scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x5c4a36, 0.9));

    const sun = new THREE.DirectionalLight(0xfff1dc, 2.0);
    sun.position.set(6.5, 13, 10.5);
    sun.target.position.set(9, 0, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -12;
    sun.shadow.camera.right = 12;
    sun.shadow.camera.top = 11;
    sun.shadow.camera.bottom = -11;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 45;
    sun.shadow.bias = -0.0008;
    scene.add(sun, sun.target);

    const fill = new THREE.PointLight(0xffd9a0, 30, 20, 2);
    fill.position.set(9, 2.8, 7);
    scene.add(fill);

    // ---------- 物理世界 ----------
    const world = new RAPIER.World({ x: 0, y: CONFIG.world.gravity, z: 0 });
    world.timestep = FIXED_DT;
    const room = new Room(world, scene);

    const query = getLaunchQuery();
    const rawCats = Number(query.cats);
    const difficulty = getDifficulty();
    const catCount =
      rawCats === 2 || rawCats === 3
        ? rawCats
        : difficulty === 'easy'
          ? 2
          : difficulty === 'hard'
            ? 3
            : undefined;
    const game = new GameWorld(world, scene, room, catCount);
    music.start();
    catVoice.preload();

    // ---------- 输入 / 镜头 / HUD ----------
    const hud = new HUD();
    const controls = new Controls();
    const followCam = new FollowCamera(camera);
    const input: PlayerInput = {
      wish: new THREE.Vector3(),
      tighten: false,
      relax: false,
      wind: false,
      cut: false,
    };
    router.handlers = [hud, controls];
    hud.onRestart = () => {
      void startSoloGame();
    };
    hud.onLobby = () => {
      showMenu();
    };
    hud.onResetView = () => {
      controls.resetView();
    };

    game.onEnd = (res) => {
      music.stop();
      hud.showEnd(res);
    };

    // ---------- 主循环 ----------
    const camTarget = new THREE.Vector3();
    let camRadius = 0.15;
    let hasTarget = false;
    let last = now();
    let acc = 0;
    let fps = 60;
    let fpsFrames = 0;
    let fpsTimer = 0;
    let running = true;
    let rafId = 0;
    let lastViewW = viewport.width;
    let lastViewH = viewport.height;

    const syncSize = () => {
      if (viewport.width === lastViewW && viewport.height === lastViewH) return;
      lastViewW = viewport.width;
      lastViewH = viewport.height;
      camera.aspect = lastViewW / lastViewH;
      camera.updateProjectionMatrix();
      view.resize();
    };

    const frame = () => {
      if (!running) return;
      const time = now();
      const dt = Math.min((time - last) / 1000, 0.1);
      last = time;

      fpsFrames++;
      fpsTimer += dt;
      if (fpsTimer >= 0.5) {
        fps = fpsFrames / fpsTimer;
        fpsFrames = 0;
        fpsTimer = 0;
      }

      controls.update(dt, game.human.alive && controls.isMoving());
      controls.wishDirection(input.wish);
      input.tighten = hud.skillHeld.tighten || hud.tightenClicked;
      input.relax = hud.skillHeld.relax;
      input.wind = hud.skillHeld.wind || hud.windClicked;
      input.cut = hud.skillHeld.cut || hud.cutClicked;

      acc += dt;
      let steps = 0;
      while (acc >= FIXED_DT && steps < 5) {
        game.fixedUpdate(FIXED_DT, input);
        acc -= FIXED_DT;
        steps++;
      }
      if (steps === 5) acc = 0;
      if (steps > 0) hud.clearClicks();

      game.sync(dt);

      const human = game.human;
      if (human.alive) {
        camTarget.copy(human.ball.position);
        camRadius = human.ball.radius;
        hasTarget = true;
      }
      if (hasTarget) {
        followCam.update(dt, camTarget, camRadius, controls.yaw, controls.pitch, human.alive ? human.ball.speed : 0);
      }
      room.updateWallCutaway(camera.position.x, camera.position.z, dt);

      hud.setElapsed(game.timeElapsed);
      hud.setExposed(human.alive && human.exposed);
      hud.setSkills(human.casting, human.cds, human.canUseCut, human.anchorId !== null);
      hud.setWindTarget(game.windHintText);
      hud.setToasts(game.toastsView);
      hud.setCats(game.catsView);
      hud.setRadar(camTarget.x, camTarget.z, controls.yaw);
      hud.setNoise(game.noiseRatio, game.noiseRadius);
      hud.setGrowth(CONFIG.cat.stun.diameter);
      if (human.alive) {
        hud.set(
          human.diameter,
          human.yarn,
          human.ball.speed,
          fps,
          human.ball.strands.length,
          human.ball.lastStrandLen,
        );
      }

      music.update(dt, game.musicTension, !game.over);

      hud.update(dt);
      const joy = controls.getJoystickState();
      hud.setJoystick(joy.active, joy.originX, joy.originY, joy.knobX, joy.knobY);

      syncSize();
      renderer.render(scene, camera);
      const shake = hud.getShakeOffset();
      presentGL(view.glCanvas, shake.x, shake.y);
      const ctx = getMainContext();
      hud.render(ctx, viewport.width, viewport.height);

      debugState.screen = 'game';
      debugState.ready = true;
      debugState.fps = fps;
      debugState.viewport = { w: Math.round(viewport.width), h: Math.round(viewport.height) };
      debugState.audioMode = getAudioMode();
      debugState.game = {
        difficulty: getDifficulty(),
        fps: Math.round(fps),
        timeElapsed: Number(game.timeElapsed.toFixed(1)),
        over: game.over,
        diameter: human.diameter,
        yarn: Number(human.yarn.toFixed(2)),
        stunDiameter: CONFIG.cat.stun.diameter,
        canStun: human.diameter >= CONFIG.cat.stun.diameter,
        exposed: human.exposed,
        alive: human.alive,
        timesCaught: game.caughtCount,
        noiseRadius: Number(game.noiseRadius.toFixed(2)),
        noiseRatio: Number(game.noiseRatio.toFixed(2)),
        cats: game.catsView,
        props: game.pushPropsView,
        casting: human.casting ? { type: human.casting.type, t: Number(human.casting.t.toFixed(2)) } : null,
        cds: {
          tighten: Number(human.cds.tighten.toFixed(2)),
          relax: Number(human.cds.relax.toFixed(2)),
          wind: Number(human.cds.wind.toFixed(2)),
          cut: Number(human.cds.cut.toFixed(2)),
        },
        anchorLinked: human.anchorId !== null,
        canUseCut: human.canUseCut,
        speed: human.alive ? Number(human.ball.speed.toFixed(2)) : 0,
        pos: {
          x: Number(camTarget.x.toFixed(2)),
          y: Number(camTarget.y.toFixed(2)),
          z: Number(camTarget.z.toFixed(2)),
        },
        yaw: Number(controls.yaw.toFixed(3)),
        pitch: Number(controls.pitch.toFixed(3)),
      };
      syncDebugStorage();

      rafId = requestFrame(frame);
    };

    soloRuntime = {
      dispose() {
        running = false;
        cancelFrame(rafId);
        music.stop();
        catVoice.purrStop();
        controls.reset();
        hud.reset();
        disposeScene(scene);
      },
    };

    console.log('[躲猫猫] 单机模式启动完成');
    rafId = requestFrame(frame);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    debugState.error = message;
    console.error('[躲猫猫] 单机模式启动失败', err);
    drawLoading(`启动失败：${message}`, '#ffb3c0');
  }
}

async function boot() {
  console.log('[躲猫猫] 启动中，主画布初始化');
  initMainCanvas();
  console.log('[躲猫猫] 主画布就绪', viewport.width, viewport.height, viewport.dpr);
  try {
    const ttApi = (globalThis as any).tt;
    ttApi?.onError?.((err: unknown) => console.error('[小游戏全局错误]', err));
  } catch {
    // ignore
  }

  drawLoading('正在启动…');
  router.onFirstTouch = () => {
    if (audioUnlocked) return;
    audioUnlocked = true;
    sfx.unlock();
    catVoice.preload();
    debugState.audioMode = getAudioMode();
  };

  const saved = getStorage(DIFFICULTY_STORAGE_KEY);
  const initialDifficulty: Difficulty = saved === 'easy' || saved === 'hard' ? saved : 'normal';
  setDifficulty(initialDifficulty);

  menu = new MenuUI();
  menu.onStart = (difficulty) => {
    setDifficulty(difficulty);
    setStorage(DIFFICULTY_STORAGE_KEY, difficulty);
    void startSoloGame();
  };
  menu.onDifficultyChange = (difficulty) => {
    setDifficulty(difficulty);
    setStorage(DIFFICULTY_STORAGE_KEY, difficulty);
  };

  onAppShow(() => {
    if (mode === 'menu') startMenuLoop();
  });
  onAppHide(() => {
    stopMenuLoop();
  });

  showMenu();
}

boot().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  debugState.error = message;
  console.error('[躲猫猫] 启动失败', err);
  try {
    drawLoading(`启动失败：${message}`, '#ffb3c0');
  } catch {
    // ignore
  }
});
