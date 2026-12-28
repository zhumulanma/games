import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Room } from './scene/room';
import { Controls } from './input/controls';
import { FollowCamera } from './camera/followCamera';
import { GameWorld } from './game/world';
import type { PlayerInput } from './game/player';
import { HUD } from './ui/hud';
import { NetworkClient } from './client/network';
import { LobbyUI } from './client/lobby';
import { lockLandscapeIfMobile } from './ui/orientation';
import { MultiplayerGame } from './client/multiplayer';
import { sfx } from './audio/sfx';
import { catVoice } from './audio/catVoice';
import { music } from './audio/music';
import { SOLO } from './config.solo';
import './style.css';

const FIXED_DT = 1 / 60;
let rapierReady = false;
let activeSoloDispose: (() => void) | null = null;

async function ensureRapier() {
  if (rapierReady) return;
  await RAPIER.init();
  rapierReady = true;
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    try {
      mesh.geometry?.dispose?.();
    } catch {
      // ignore
    }
    const raw = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    const mats = Array.isArray(raw) ? raw : raw ? [raw] : [];
    for (const mat of mats) {
      const anyMat = mat as unknown as Record<string, { dispose?: () => void }>;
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

async function boot() {
  // 用户首次交互时解锁 WebAudio
  const unlock = () => sfx.unlock();
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  // 手机端：在大厅点击操作时尝试全屏并锁定横屏
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('#lobby-overlay button')) lockLandscapeIfMobile();
    },
    true,
  );

  // 先显示大厅界面
  const networkClient = new NetworkClient();
  const lobby = new LobbyUI(networkClient);

  lobby.onStart((isMultiplayer: boolean) => {
    lockLandscapeIfMobile();
    if (isMultiplayer) {
      startMultiplayerGame(networkClient);
    } else {
      void startSoloGame(lobby);
    }
  });

  lobby.show();
}

/** 单人模式：对齐抖音小游戏单机玩法（多猫、噪音、疲劳睡眠、推动小物件、雷达与撞晕通关） */
async function startSoloGame(lobby: LobbyUI) {
  activeSoloDispose?.();
  activeSoloDispose = null;

  await ensureRapier();
  document.getElementById('loading')?.remove();

  // ---------- 渲染器 ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  document.getElementById('app')!.appendChild(renderer.domElement);

  // ---------- 场景 / 相机 ----------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x232833);
  scene.fog = new THREE.Fog(0x232833, 24, 52);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.05, 80);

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
  const world = new RAPIER.World({ x: 0, y: SOLO.world.gravity, z: 0 });
  world.timestep = FIXED_DT;

  const room = new Room(world, scene);

  const params = new URLSearchParams(location.search);
  const rawCats = Number(params.get('cats'));
  const catCount = rawCats === 2 || rawCats === 3 ? rawCats : undefined;

  const game = new GameWorld(world, scene, room, catCount);
  music.start();
  catVoice.preload();

  // ---------- 输入 / 镜头 / HUD ----------
  const hud = new HUD();
  hud.enableSoloHud();
  const controls = new Controls(renderer.domElement, hud.joyBase, hud.joyKnob);
  const followCam = new FollowCamera(camera);

  const input: PlayerInput = {
    wish: new THREE.Vector3(),
    tighten: false,
    relax: false,
    wind: false,
    cut: false,
  };

  controls.onDebugKey = (key) => {
    if (!game.human.alive) return;
    if (key === ']') game.human.ball.addStrand(6);
    if (key === '[') game.human.ball.takeOuterStrand();
  };

  hud.onResetView = () => controls.resetView();
  hud.onRestart = () => {
    void startSoloGame(lobby);
  };
  hud.onLobby = () => {
    activeSoloDispose?.();
    activeSoloDispose = null;
    lobby.show();
  };

  game.onEnd = (res) => {
    music.stop();
    hud.showSoloEnd(res);
  };

  // ---------- 主循环 ----------
  const camTarget = new THREE.Vector3();
  let camRadius = 0.15;
  let hasTarget = false;

  let last = performance.now();
  let acc = 0;
  let fps = 60;
  let fpsFrames = 0;
  let fpsTimer = 0;
  let disposed = false;

  const onResize = () => {
    if (disposed) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  renderer.setAnimationLoop(() => {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    fpsFrames++;
    fpsTimer += dt;
    if (fpsTimer >= 0.5) {
      fps = fpsFrames / fpsTimer;
      fpsFrames = 0;
      fpsTimer = 0;
    }

    controls.update(dt);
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
    hud.setGrowth(human.diameter, SOLO.cat.stun.diameter);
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

    renderer.render(scene, camera);
  });

  activeSoloDispose = () => {
    if (disposed) return;
    disposed = true;
    renderer.setAnimationLoop(null);
    window.removeEventListener('resize', onResize);
    music.stop();
    catVoice.purrStop();
    controls.dispose();
    hud.dispose();
    room.resetWallCutaway();
    disposeObjectTree(scene);
    renderer.dispose();
    renderer.domElement.remove();
  };
}

/** 联机模式 */
async function startMultiplayerGame(networkClient: NetworkClient) {
  activeSoloDispose?.();
  activeSoloDispose = null;
  document.getElementById('loading')?.remove();
  await ensureRapier();
  const game = new MultiplayerGame(networkClient);
  game.start();
}

boot().catch((err) => {
  const el = document.getElementById('loading');
  if (el) el.textContent = `启动失败：${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
