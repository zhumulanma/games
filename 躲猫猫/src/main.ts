import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from './config';
import { Room } from './scene/room';
import { Controls } from './input/controls';
import { FollowCamera } from './camera/followCamera';
import { GameWorld } from './game/world';
import type { PlayerInput } from './game/player';
import { HUD } from './ui/hud';
import { NetworkClient } from './client/network';
import { LobbyUI } from './client/lobby';
import { MultiplayerGame } from './client/multiplayer';
import { sfx } from './audio/sfx';
import { catVoice } from './audio/catVoice';
import { music } from './audio/music';
import './style.css';

const FIXED_DT = 1 / 60;

async function boot() {
  // 用户首次交互时解锁 WebAudio
  const unlock = () => sfx.unlock();
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  // 先显示大厅界面
  const networkClient = new NetworkClient();
  const lobby = new LobbyUI(networkClient);

  lobby.onStart((isMultiplayer: boolean) => {
    if (isMultiplayer) {
      startMultiplayerGame(networkClient);
    } else {
      startSoloGame();
    }
  });

  lobby.show();
}

/** 单人模式（原逻辑） */
async function startSoloGame() {
  const loading = document.getElementById('loading')!;
  await RAPIER.init();
  loading.remove();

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

  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.05, 80);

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

  const params = new URLSearchParams(location.search);
  const paramDuration = Number(params.get('m'));
  const duration = paramDuration > 0 ? paramDuration : CONFIG.match.duration;
  const bots = params.has('bots') ? Math.max(0, Math.min(5, Number(params.get('bots')))) : 1;

  const game = new GameWorld(world, scene, room, bots, duration);
  music.start();
  catVoice.preload();

  // ---------- 输入 / 镜头 / HUD ----------
  const hud = new HUD();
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

  game.onEnd = (res) => {
    music.stop();
    const rows = res.ranking.map((p) => ({
      name: p.name,
      diameter: p.eliminated ? 0 : p.diameter,
      you: p === game.human,
      out: p.eliminated,
    }));
    const won = res.ranking[0] === game.human;
    hud.showEnd(won ? '你赢了' : res.reason === 'time' ? '时间到' : '本局结束', rows);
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

  renderer.setAnimationLoop(() => {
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

    hud.setTimer(game.timeLeft);
    hud.setExposed(human.alive && human.exposed);
    hud.setSkills(human.casting, human.cds, human.canUseCut, human.anchorId !== null);
    hud.setWindTarget(game.windHintText);
    hud.setToasts(game.toastsView);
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

    // 背景音乐紧张度：猫越近越紧凑
    const cp = game.cat.position;
    const hp = human.ball.position;
    const dist = Math.hypot(cp.x - hp.x, cp.z - hp.z);
    let tension = 1 - dist / 9;
    if (game.cat.state === 'CHASE') tension += 0.18;
    else if (game.cat.state === 'POUNCE') tension += 0.32;
    else if (game.cat.state === 'PLAY') tension += 0.1;
    music.update(dt, Math.max(0, Math.min(1, tension)), !game.over);

    renderer.render(scene, camera);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

/** 联机模式 */
async function startMultiplayerGame(networkClient: NetworkClient) {
  const loading = document.getElementById('loading')!;
  loading.textContent = '正在初始化联机模式...';
  await RAPIER.init();
  loading.remove();
  const game = new MultiplayerGame(networkClient);
  game.start();
}

boot().catch((err) => {
  const el = document.getElementById('loading');
  if (el) el.textContent = `启动失败：${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
