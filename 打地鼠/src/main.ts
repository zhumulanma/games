import './style.css';
import * as THREE from 'three';
import { Input } from './input';
import { AudioEngine } from './audio';
import { UI } from './ui/ui';
import { Game } from './game/game';

const container = document.getElementById('app');
if (!container) throw new Error('缺少 #app 容器');

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04090b);
scene.fog = new THREE.FogExp2(0x081820, 0.02);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 140);
camera.position.set(10, 5.5, 10);
camera.lookAt(0, 1.6, 0);

const input = new Input();
input.bindCanvas(renderer.domElement);

const audio = new AudioEngine();
const ui = new UI();
const game = new Game({ scene, camera, input, audio, ui });

if (import.meta.env.DEV) {
  (window as unknown as { __ratGame: Game }).__ratGame = game;
}

ui.hideLoading();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  game.update(dt);
  renderer.render(scene, camera);
});
