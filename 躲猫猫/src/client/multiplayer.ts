import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, clamp } from '../config';
import { Room } from '../scene/room';
import { Controls } from '../input/controls';
import { FollowCamera } from '../camera/followCamera';
import { HUD } from '../ui/hud';
import { BallPhysics, type PlayerInput } from '../shared/ballPhysics';
import type {
  PlayerRanking,
  PlayerSnapshot,
  SnapshotMessage,
  WelcomeMessage,
} from '../shared/protocol';
import type { NetworkClient } from './network';
import { BallView, CatView, createYarnView } from './views';
import { music } from '../audio/music';
import { catVoice } from '../audio/catVoice';

const DT = 1 / 30;
const INTERPOLATION_MS = 100;

interface PendingInput {
  seq: number;
  input: PlayerInput;
}

interface TimedSnapshot {
  receivedAt: number;
  snapshot: SnapshotMessage;
}

interface RemoteBody {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  radius: number;
}

function fromWelcome(welcome: WelcomeMessage): SnapshotMessage {
  return {
    type: 'snapshot',
    tick: welcome.tick,
    phase: welcome.phase,
    timeLeft: welcome.timeLeft,
    hostId: welcome.hostId,
    players: welcome.players,
    cat: welcome.cat,
    yarns: welcome.yarns,
    mopDown: welcome.mopDown,
    traps: welcome.traps,
    decoys: welcome.decoys,
  };
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
}

/** 联机客户端：本地预测/和解 + 其他实体 100 ms 插值 */
export class MultiplayerGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly world: RAPIER.World;
  private readonly room: Room;
  private readonly hud = new HUD();
  private readonly controls: Controls;
  private readonly followCam: FollowCamera;
  private readonly catView: CatView;
  private readonly catBody: RAPIER.RigidBody;
  private readonly views = new Map<number, BallView>();
  private readonly remoteBodies = new Map<number, RemoteBody>();
  private readonly yarnViews = new Map<number, THREE.Group>();
  private readonly trapViews = new Map<number, THREE.Mesh>();
  private readonly decoyViews = new Map<number, THREE.Mesh>();
  private readonly frames: TimedSnapshot[] = [];
  private readonly predictionOffset = new THREE.Vector3();
  private readonly toasts: { text: string; life: number }[] = [];

  private localBall: BallPhysics | null = null;
  private localState: PlayerSnapshot | null = null;
  private latest: SnapshotMessage;
  private pending: PendingInput[] = [];
  private accumulator = 0;
  private lastTime = performance.now();
  private ended = false;
  private fps = 60;
  private fpsFrames = 0;
  private fpsTimer = 0;

  constructor(private readonly network: NetworkClient) {
    const initial = network.latestSnapshot ?? (network.welcome ? fromWelcome(network.welcome) : null);
    if (!initial || !network.welcome) throw new Error('缺少房间初始状态');
    this.latest = initial;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    document.getElementById('app')!.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x232833);
    this.scene.fog = new THREE.Fog(0x232833, 24, 52);
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.05, 80);
    this.setupLights();

    this.world = new RAPIER.World({ x: 0, y: CONFIG.world.gravity, z: 0 });
    this.world.timestep = DT;
    this.room = new Room(this.world, this.scene);
    this.catView = new CatView(this.scene);
    this.catBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.world.createCollider(RAPIER.ColliderDesc.capsule(0.18, 0.18).setFriction(0.6), this.catBody);

    this.controls = new Controls(this.renderer.domElement, this.hud.joyBase, this.hud.joyKnob);
    this.followCam = new FollowCamera(this.camera);
    this.applySnapshot(initial);

    network.callbacks.onWelcome = () => undefined;
    network.callbacks.onSnapshot = (msg) => this.applySnapshot(msg);
    network.callbacks.onEvent = (text) => this.addToast(text);
    network.callbacks.onEnd = (ranking, reason) => this.onEnd(ranking, reason);
    network.callbacks.onError = (text) => this.addToast(text);
    network.callbacks.onDisconnect = () => {
      if (!this.ended) {
        this.ended = true;
        music.stop();
        catVoice.purrStop();
        this.hud.showEnd('与服务器断开连接', []);
      }
    };

    window.addEventListener('resize', this.onResize);
  }

  start() {
    music.start();
    catVoice.preload();
    this.renderer.setAnimationLoop(this.frame);
  }

  private setupLights() {
    this.scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x5c4a36, 0.9));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2);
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
    this.scene.add(sun, sun.target);
    const fill = new THREE.PointLight(0xffd9a0, 30, 20, 2);
    fill.position.set(9, 2.8, 7);
    this.scene.add(fill);
  }

  private applySnapshot(snapshot: SnapshotMessage) {
    this.latest = snapshot;
    this.frames.push({ receivedAt: performance.now(), snapshot });
    while (this.frames.length > 30) this.frames.shift();
    this.syncPlayers(snapshot.players);
    this.syncYarns(snapshot);
    this.syncTease(snapshot);

    const self = snapshot.players.find((p) => p.id === this.network.playerId);
    if (self) {
      this.localState = self;
      if (!self.eliminated) this.reconcile(self);
      else if (this.localBall) this.localBall.body.setEnabled(false);
    }

    if (snapshot.mopDown && this.room.knockables.some((k) => k.armed)) {
      this.room.knockDown(new THREE.Vector3(-1, 0, 0));
    }
  }

  private syncPlayers(players: PlayerSnapshot[]) {
    const ids = new Set(players.map((p) => p.id));
    for (const [id, view] of this.views) {
      if (ids.has(id)) continue;
      view.dispose();
      this.views.delete(id);
      const remote = this.remoteBodies.get(id);
      if (remote) this.world.removeRigidBody(remote.body);
      this.remoteBodies.delete(id);
    }

    for (const p of players) {
      if (!this.views.has(p.id)) this.views.set(p.id, new BallView(this.scene, p.color));
      if (p.id === this.network.playerId) {
        if (!this.localBall && !p.eliminated) {
          this.localBall = new BallPhysics(this.world, p);
          this.localBall.setYarnTotal(p.yarn);
          this.localBall.resetState(p, { x: p.vx, y: p.vy, z: p.vz }, p.held);
        }
        continue;
      }
      let remote = this.remoteBodies.get(p.id);
      if (!remote) {
        const body = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z),
        );
        const collider = this.world.createCollider(RAPIER.ColliderDesc.ball(p.diameter / 2), body);
        remote = { body, collider, radius: p.diameter / 2 };
        this.remoteBodies.set(p.id, remote);
      }
      remote.body.setEnabled(!p.eliminated);
      this.updateRemoteCollider(remote, p.diameter / 2);
    }
  }

  private updateRemoteCollider(remote: RemoteBody, radius: number) {
    if (Math.abs(remote.radius - radius) < 1e-4) return;
    this.world.removeCollider(remote.collider, true);
    remote.collider = this.world.createCollider(RAPIER.ColliderDesc.ball(radius), remote.body);
    remote.radius = radius;
  }

  private syncYarns(snapshot: SnapshotMessage) {
    const active = new Set(snapshot.yarns.map((y) => y.id));
    for (const [id, view] of this.yarnViews) {
      if (active.has(id)) continue;
      this.scene.remove(view);
      this.yarnViews.delete(id);
    }
    for (const yarn of snapshot.yarns) {
      if (this.yarnViews.has(yarn.id)) continue;
      const view = createYarnView(yarn);
      this.yarnViews.set(yarn.id, view);
      this.scene.add(view);
    }
  }

  /** 同步其他玩家甩出的线团与布下的绊线 */
  private syncTease(snapshot: SnapshotMessage) {
    const traps = snapshot.traps ?? [];
    const decoys = snapshot.decoys ?? [];
    const trapIds = new Set(traps.map((t) => t.id));
    for (const [id, view] of this.trapViews) {
      if (trapIds.has(id)) continue;
      this.scene.remove(view);
      view.geometry.dispose();
      (view.material as THREE.Material).dispose();
      this.trapViews.delete(id);
    }
    for (const trap of traps) {
      if (this.trapViews.has(trap.id)) continue;
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.2, 0.018, 6, 18),
        new THREE.MeshBasicMaterial({ color: 0xff5a6a, transparent: true, opacity: 0.8 }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(trap.x, 0.03, trap.z);
      this.trapViews.set(trap.id, mesh);
      this.scene.add(mesh);
    }

    const decoyIds = new Set(decoys.map((d) => d.id));
    for (const [id, view] of this.decoyViews) {
      if (decoyIds.has(id)) continue;
      this.scene.remove(view);
      view.geometry.dispose();
      (view.material as THREE.Material).dispose();
      this.decoyViews.delete(id);
    }
    for (const decoy of decoys) {
      if (this.decoyViews.has(decoy.id)) continue;
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xffd76a, roughness: 0.9 }),
      );
      mesh.position.set(decoy.x, 0.12, decoy.z);
      mesh.castShadow = true;
      this.decoyViews.set(decoy.id, mesh);
      this.scene.add(mesh);
    }
  }

  /** 权威位置 + 未确认输入重放；视觉误差平滑衰减 */
  private reconcile(self: PlayerSnapshot) {
    if (!this.localBall) return;
    const ball = this.localBall;
    const oldPos = ball.position;
    const previousVisual = new THREE.Vector3(oldPos.x, oldPos.y, oldPos.z).add(this.predictionOffset);
    this.pending = this.pending.filter((p) => p.seq > self.ack);

    ball.setYarnTotal(self.yarn);
    ball.resetState(self, { x: self.vx, y: self.vy, z: self.vz }, self.held);
    if (!self.held && self.stun <= 0) {
      for (const pending of this.pending) {
        ball.update(DT, pending.input, !!self.casting);
        this.world.step();
      }
    }

    const corrected = ball.position;
    this.predictionOffset.copy(previousVisual).sub(new THREE.Vector3(corrected.x, corrected.y, corrected.z));
    if (this.predictionOffset.length() > 0.8) this.predictionOffset.set(0, 0, 0);
  }

  private frame = () => {
    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;
    this.fpsFrames++;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.fps = this.fpsFrames / this.fpsTimer;
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }

    this.controls.update(dt);
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= DT && steps < 5) {
      this.fixedTick();
      this.accumulator -= DT;
      steps++;
    }
    if (steps === 5) this.accumulator = 0;

    this.predictionOffset.multiplyScalar(Math.exp(-dt * 14));
    const interpolated = this.sample(now - INTERPOLATION_MS);
    this.syncVisuals(interpolated, dt, now);
    this.room.syncKnockables();
    this.updateHUD(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private fixedTick() {
    if (this.latest.phase !== 'running' || this.ended) return;
    const input: PlayerInput = {
      moveX: this.controls.moveX,
      moveY: this.controls.moveY,
      yaw: this.controls.yaw,
      tighten: this.hud.skillHeld.tighten || this.hud.tightenClicked,
      wind: this.hud.skillHeld.wind || this.hud.windClicked,
      cut: this.hud.skillHeld.cut || this.hud.cutClicked,
    };
    const seq = this.network.sendInput(
      input.moveX,
      input.moveY,
      input.yaw,
      {
        tighten: input.tighten,
        wind: input.wind,
        cut: input.cut,
      },
      this.hud.trapHeld || this.hud.trapClicked,
    );
    this.hud.clearClicks();
    if (seq > 0) {
      this.pending.push({ seq, input: { ...input } });
      if (this.pending.length > 120) this.pending.shift();
    }

    const sample = this.sample(performance.now() - INTERPOLATION_MS);
    if (sample) this.syncKinematicBodies(sample);
    if (!this.localBall || !this.localState || this.localState.eliminated) return;
    if (this.localState.held || this.localState.stun > 0) {
      this.world.step();
      return;
    }
    this.localBall.update(DT, input, !!this.localState.casting);
    this.world.step();
  }

  private syncKinematicBodies(sample: SnapshotMessage) {
    for (const p of sample.players) {
      if (p.id === this.network.playerId) continue;
      const remote = this.remoteBodies.get(p.id);
      if (!remote) continue;
      remote.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z });
      this.updateRemoteCollider(remote, p.diameter / 2);
    }
    this.catBody.setNextKinematicTranslation({ x: sample.cat.x, y: 0.36, z: sample.cat.z });
  }

  private sample(time: number): SnapshotMessage | null {
    if (this.frames.length === 0) return this.latest;
    if (this.frames.length === 1) return this.frames[0].snapshot;
    let a = this.frames[0];
    let b = this.frames[this.frames.length - 1];
    for (let i = 0; i < this.frames.length - 1; i++) {
      if (this.frames[i].receivedAt <= time && this.frames[i + 1].receivedAt >= time) {
        a = this.frames[i];
        b = this.frames[i + 1];
        break;
      }
      if (time < this.frames[0].receivedAt) {
        a = this.frames[0];
        b = this.frames[0];
        break;
      }
      if (time > this.frames[this.frames.length - 1].receivedAt) {
        a = this.frames[this.frames.length - 1];
        b = a;
        break;
      }
    }
    const span = Math.max(1, b.receivedAt - a.receivedAt);
    const t = THREE.MathUtils.clamp((time - a.receivedAt) / span, 0, 1);
    const oldById = new Map(a.snapshot.players.map((p) => [p.id, p]));
    const players = b.snapshot.players.map((p) => {
      const prev = oldById.get(p.id) ?? p;
      return {
        ...p,
        x: THREE.MathUtils.lerp(prev.x, p.x, t),
        y: THREE.MathUtils.lerp(prev.y, p.y, t),
        z: THREE.MathUtils.lerp(prev.z, p.z, t),
        diameter: THREE.MathUtils.lerp(prev.diameter, p.diameter, t),
      };
    });
    return {
      ...b.snapshot,
      players,
      cat: {
        ...b.snapshot.cat,
        x: THREE.MathUtils.lerp(a.snapshot.cat.x, b.snapshot.cat.x, t),
        y: THREE.MathUtils.lerp(a.snapshot.cat.y, b.snapshot.cat.y, t),
        z: THREE.MathUtils.lerp(a.snapshot.cat.z, b.snapshot.cat.z, t),
        yaw: lerpAngle(a.snapshot.cat.yaw, b.snapshot.cat.yaw, t),
      },
    };
  }

  private syncVisuals(sample: SnapshotMessage | null, dt: number, now: number) {
    if (!sample) return;
    const byId = new Map(sample.players.map((p) => [p.id, p]));
    let cameraTarget: THREE.Vector3 | null = null;
    let cameraRadius = 0.15;
    let cameraSpeed = 0;

    for (const [id, view] of this.views) {
      if (id === this.network.playerId && this.localBall && this.localState) {
        const p = this.localBall.position;
        const v = this.localBall.velocity;
        const x = p.x + this.predictionOffset.x;
        const y = p.y + this.predictionOffset.y;
        const z = p.z + this.predictionOffset.z;
        view.update(x, y, z, v.x, v.z, this.localBall.diameter, this.localState.exposed, this.localState.eliminated, dt);
        cameraTarget = new THREE.Vector3(x, y, z);
        cameraRadius = this.localBall.radius;
        cameraSpeed = this.localBall.speed;
      } else {
        const p = byId.get(id) ?? this.latest.players.find((q) => q.id === id);
        if (!p) continue;
        view.update(p.x, p.y, p.z, p.vx, p.vz, p.diameter, p.exposed, p.eliminated, dt);
        if (id === this.network.playerId) cameraTarget = new THREE.Vector3(p.x, p.y, p.z);
      }
    }

    let catLook: THREE.Vector3 | null = null;
    const targetId = sample.cat.targetId;
    if (targetId !== undefined) {
      const tp = byId.get(targetId);
      if (tp) catLook = new THREE.Vector3(tp.x, tp.y, tp.z);
    }
    this.catView.update(sample.cat, dt, catLook);
    if (cameraTarget) this.followCam.update(dt, cameraTarget, cameraRadius, this.controls.yaw, this.controls.pitch, cameraSpeed);

    // 紧张度：猫离自己越近、处于追击/扑击时越高
    const self = this.localBall?.position;
    if (self && !this.ended) {
      const d = Math.hypot(sample.cat.x - self.x, sample.cat.z - self.z);
      let tension = 1 - d / 9;
      if (sample.cat.state === 'CHASE') tension += 0.18;
      else if (sample.cat.state === 'POUNCE') tension += 0.32;
      else if (sample.cat.state === 'PLAY') tension += 0.1;
      music.update(dt, clamp(tension, 0, 1), this.latest.phase === 'running');
    } else {
      music.update(dt, 0, false);
    }

    while (this.frames.length > 2 && this.frames[0].receivedAt < now - 1000) this.frames.shift();
  }

  private updateHUD(dt: number) {
    const self = this.localState;
    this.hud.setTimer(this.latest.timeLeft);
    this.hud.setExposed(!!self && self.exposed && !self.eliminated);
    if (self) {
      const casting = self.casting
        ? { type: self.casting.type, t: self.casting.progress * CONFIG.skills[self.casting.type].cast }
        : null;
      this.hud.setSkills(casting, self.cooldowns, self.exposed || self.held);
      this.hud.setTrapCd(self.teaseCd);
      this.hud.set(self.diameter, self.yarn, this.localBall?.speed ?? 0, this.fps, self.strandCount);
    } else {
      this.hud.setSkills(null, { tighten: 0, wind: 0, cut: 0 }, false);
      this.hud.setTrapCd(0);
    }
    for (const toast of this.toasts) toast.life -= dt;
    while (this.toasts[0]?.life <= 0) this.toasts.shift();
    this.hud.setToasts(this.toasts);
  }

  private addToast(text: string) {
    if (this.toasts.length >= 6) this.toasts.shift();
    this.toasts.push({ text, life: 2.4 });
  }

  private onEnd(ranking: PlayerRanking[], reason: 'time' | 'last') {
    if (this.ended) return;
    this.ended = true;
    music.stop();
    catVoice.purrStop();
    const rows = ranking.map((p) => ({
      name: p.name,
      diameter: p.eliminated ? 0 : p.diameter,
      you: p.id === this.network.playerId,
      out: p.eliminated,
    }));
    const winner = ranking[0]?.id === this.network.playerId;
    this.hud.showEnd(winner ? '你赢了' : reason === 'time' ? '时间到' : '本局结束', rows);
  }

  private onResize = () => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}
