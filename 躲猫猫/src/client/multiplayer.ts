import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, clamp } from '../config';
import { Room } from '../scene/room';
import { Controls } from '../input/controls';
import { FollowCamera } from '../camera/followCamera';
import { HUD } from '../ui/hud';
import { BallPhysics, type PlayerInput } from '../shared/ballPhysics';
import type {
  CatSnapshot,
  PlayerRanking,
  PlayerSnapshot,
  PushPropSnapshot,
  SnapshotMessage,
  WelcomeMessage,
} from '../shared/protocol';
import { SOLO } from '../config.solo';
import { PUSH_PROP_SPOTS } from '../shared/pushProps';
import { createPushPropMesh } from '../shared/pushPropMesh';
import type { NetworkClient } from './network';
import { BallView, CatView, createYarnView } from './views';
import { anchorName, getAnchor } from '../shared/anchors';
import { applyAnchorConstraint, applyEntangleConstraint } from '../shared/tether';
import { TargetHighlight } from '../player/targetHighlight';
import { music } from '../audio/music';
import { catVoice } from '../audio/catVoice';
import { catStateLabel } from '../game/world';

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
    cats: welcome.cats,
    props: welcome.props,
    yarns: welcome.yarns,
    mopDown: welcome.mopDown,
  };
}

function snapshotCats(s: SnapshotMessage): CatSnapshot[] {
  return s.cats && s.cats.length > 0 ? s.cats : [s.cat];
}

/** 联机高处小物件的纯渲染视图 */
function createPropView(id: number): THREE.Group {
  const def = PUSH_PROP_SPOTS.find((d) => d.id === id) ?? PUSH_PROP_SPOTS[0];
  return createPushPropMesh(def);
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
  private readonly catViews = new Map<number, CatView>();
  private readonly catBodies = new Map<number, RAPIER.RigidBody>();
  private readonly propViews = new Map<number, THREE.Group>();
  private readonly views = new Map<number, BallView>();
  private readonly remoteBodies = new Map<number, RemoteBody>();
  private readonly yarnViews = new Map<number, THREE.Group>();
  private readonly linkLines = new Map<string, THREE.Line>();
  private readonly targetHighlight: TargetHighlight;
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
  private windHintLabel: string | null = null;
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
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.05, 80);
    this.setupLights();

    this.world = new RAPIER.World({ x: 0, y: CONFIG.world.gravity, z: 0 });
    this.world.timestep = DT;
    this.room = new Room(this.world, this.scene);
    this.targetHighlight = new TargetHighlight(this.scene);

    for (const def of PUSH_PROP_SPOTS) {
      const view = createPropView(def.id);
      this.propViews.set(def.id, view);
      this.scene.add(view);
    }

    this.controls = new Controls(this.renderer.domElement, this.hud.joyBase, this.hud.joyKnob);
    this.hud.onResetView = () => this.controls.resetView();
    this.hud.enableEnhancedHud();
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

  private syncProps(props: PushPropSnapshot[] | undefined) {
    if (!props) return;
    for (const p of props) {
      let view = this.propViews.get(p.id);
      if (!view) {
        view = createPropView(p.id);
        this.propViews.set(p.id, view);
        this.scene.add(view);
      }
      view.position.set(p.x, p.y, p.z);
      if (p.qx !== undefined) view.quaternion.set(p.qx, p.qy ?? 0, p.qz ?? 0, p.qw ?? 1);
    }
  }

  private syncCatBodies(cats: CatSnapshot[]) {
    const ids = new Set(cats.map((c) => c.id ?? 0));
    for (const [id, body] of this.catBodies) {
      if (ids.has(id)) continue;
      this.world.removeRigidBody(body);
      this.catBodies.delete(id);
    }
    for (const cat of cats) {
      const id = cat.id ?? 0;
      if (!this.catBodies.has(id)) {
        const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
        this.world.createCollider(RAPIER.ColliderDesc.capsule(0.18, 0.18).setFriction(0.6), body);
        this.catBodies.set(id, body);
      }
      if (!this.catViews.has(id)) this.catViews.set(id, new CatView(this.scene));
    }
  }

  private applySnapshot(snapshot: SnapshotMessage) {
    this.latest = snapshot;
    this.frames.push({ receivedAt: performance.now(), snapshot });
    while (this.frames.length > 30) this.frames.shift();
    this.syncPlayers(snapshot.players);
    this.syncYarns(snapshot);
    this.syncCatBodies(snapshotCats(snapshot));
    this.syncProps(snapshot.props);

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
      const scale = Math.min(
        self.casting ? CONFIG.exposure.castingMoveScale : 1,
        self.entangledWith !== null ? CONFIG.entangle.moveScale : 1,
      );
      const airControl = self.anchorId !== null ? CONFIG.anchor.swingAirControl : undefined;
      for (const pending of this.pending) {
        ball.update(DT, pending.input, scale, airControl);
        this.world.step();
        this.applyLocalLinks(self);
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
      relax: this.hud.skillHeld.relax,
      wind: this.hud.skillHeld.wind || this.hud.windClicked,
      cut: this.hud.skillHeld.cut || this.hud.cutClicked,
    };
    const seq = this.network.sendInput(
      input.moveX,
      input.moveY,
      input.yaw,
      {
        tighten: input.tighten,
        relax: input.relax,
        wind: input.wind,
        cut: input.cut,
      },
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
    const self = this.localState;
    const scale = Math.min(
      self.casting ? CONFIG.exposure.castingMoveScale : 1,
      self.entangledWith !== null ? CONFIG.entangle.moveScale : 1,
    );
    const airControl = self.anchorId !== null ? CONFIG.anchor.swingAirControl : undefined;
    this.localBall.update(DT, input, scale, airControl);
    this.world.step();
    this.applyLocalLinks(self);
  }

  /** 本地预测同步挂点 / 缠绕约束 */
  private applyLocalLinks(self: PlayerSnapshot) {
    if (!this.localBall) return;
    if (self.anchorId !== null && self.anchorRope > 0) {
      const anchor = getAnchor(self.anchorId);
      if (anchor) applyAnchorConstraint(this.localBall.body, anchor, self.anchorRope);
    }
    if (self.entangledWith !== null) {
      const remote = this.remoteBodies.get(self.entangledWith);
      if (remote) {
        applyEntangleConstraint(
          this.localBall.body,
          this.localBall.radius,
          remote.body,
          remote.radius,
          CONFIG.entangle.maxGap,
        );
      }
    }
  }

  private syncKinematicBodies(sample: SnapshotMessage) {
    for (const p of sample.players) {
      if (p.id === this.network.playerId) continue;
      const remote = this.remoteBodies.get(p.id);
      if (!remote) continue;
      remote.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z });
      this.updateRemoteCollider(remote, p.diameter / 2);
    }
    for (const cat of snapshotCats(sample)) {
      const body = this.catBodies.get(cat.id ?? 0);
      if (body) body.setNextKinematicTranslation({ x: cat.x, y: cat.y + 0.36, z: cat.z });
    }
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
    const aCats = new Map(snapshotCats(a.snapshot).map((c) => [c.id ?? 0, c]));
    const cats = snapshotCats(b.snapshot).map((cat) => {
      const prev = aCats.get(cat.id ?? 0) ?? cat;
      return {
        ...cat,
        x: THREE.MathUtils.lerp(prev.x, cat.x, t),
        y: THREE.MathUtils.lerp(prev.y, cat.y, t),
        z: THREE.MathUtils.lerp(prev.z, cat.z, t),
        yaw: lerpAngle(prev.yaw, cat.yaw, t),
      };
    });
    const aProps = new Map((a.snapshot.props ?? []).map((p) => [p.id, p]));
    const props = (b.snapshot.props ?? []).map((p) => {
      const prev = aProps.get(p.id) ?? p;
      const merged: PushPropSnapshot = {
        ...p,
        x: THREE.MathUtils.lerp(prev.x, p.x, t),
        y: THREE.MathUtils.lerp(prev.y, p.y, t),
        z: THREE.MathUtils.lerp(prev.z, p.z, t),
      };
      if (p.qx !== undefined && prev.qx !== undefined) {
        const qa = new THREE.Quaternion(prev.qx, prev.qy ?? 0, prev.qz ?? 0, prev.qw ?? 1);
        const qb = new THREE.Quaternion(p.qx, p.qy ?? 0, p.qz ?? 0, p.qw ?? 1);
        qa.slerp(qb, t);
        merged.qx = qa.x;
        merged.qy = qa.y;
        merged.qz = qa.z;
        merged.qw = qa.w;
      }
      return merged;
    });
    return {
      ...b.snapshot,
      players,
      cats,
      cat: cats[0] ?? b.snapshot.cat,
      props,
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

    for (const cat of snapshotCats(sample)) {
      const id = cat.id ?? 0;
      let view = this.catViews.get(id);
      if (!view) {
        view = new CatView(this.scene);
        this.catViews.set(id, view);
      }
      let catLook: THREE.Vector3 | null = null;
      if (cat.targetId !== undefined) {
        const tp = byId.get(cat.targetId);
        if (tp) catLook = new THREE.Vector3(tp.x, tp.y, tp.z);
      }
      view.update(cat, dt, catLook);
    }
    this.syncProps(sample.props);
    this.syncLinkVisuals(sample);
    this.syncWindHint(sample, dt);
    if (cameraTarget) this.followCam.update(dt, cameraTarget, cameraRadius, this.controls.yaw, this.controls.pitch, cameraSpeed);
    this.room.updateWallCutaway(this.camera.position.x, this.camera.position.z, dt);

    // 紧张度：未晕/未睡的猫离自己越近、处于追击/扑击时越高
    const self = this.localBall?.position;
    if (self && !this.ended) {
      let minDist = Infinity;
      let tension = 0;
      for (const cat of snapshotCats(sample)) {
        if (cat.state === 'STUNNED') continue;
        const d = Math.hypot(cat.x - self.x, cat.z - self.z) + (cat.state === 'SLEEP' ? 4 : 0);
        if (d < minDist) minDist = d;
        if (cat.state === 'CHASE' || cat.state === 'POUNCE') tension = Math.max(tension, 1 - d / 9 + 0.18);
        else if (cat.state === 'PLAY') tension = Math.max(tension, 1 - d / 9 + 0.1);
        else if (cat.state === 'INVESTIGATE' || cat.state === 'GO_SLEEP') tension = Math.max(tension, 1 - d / 9 + 0.05);
      }
      if (minDist === Infinity) tension = 0.15;
      else tension = Math.max(tension, 1 - minDist / 9);
      music.update(dt, clamp(tension, 0, 1), this.latest.phase === 'running');
    } else {
      music.update(dt, 0, false);
    }

    while (this.frames.length > 2 && this.frames[0].receivedAt < now - 1000) this.frames.shift();
  }

  /** 绘制其他玩家 / 自己的挂点与缠绕连线 */
  private syncLinkVisuals(sample: SnapshotMessage) {
    const positions = new Map<number, { x: number; y: number; z: number }>();
    for (const p of sample.players) {
      if (p.id === this.network.playerId && this.localBall) {
        const lp = this.localBall.position;
        positions.set(p.id, {
          x: lp.x + this.predictionOffset.x,
          y: lp.y + this.predictionOffset.y,
          z: lp.z + this.predictionOffset.z,
        });
      } else {
        positions.set(p.id, p);
      }
    }

    const active = new Set<string>();
    const drawLine = (key: string, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
      active.add(key);
      let line = this.linkLines.get(key);
      if (!line) {
        line = new THREE.Line(
          new THREE.BufferGeometry(),
          new THREE.LineBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.9 }),
        );
        line.frustumCulled = false;
        this.linkLines.set(key, line);
        this.scene.add(line);
      }
      line.geometry.setFromPoints([
        new THREE.Vector3(a.x, a.y, a.z),
        new THREE.Vector3(b.x, b.y, b.z),
      ]);
    };

    for (const p of sample.players) {
      if (p.eliminated) continue;
      const pos = positions.get(p.id);
      if (!pos) continue;
      if (p.anchorId !== null) {
        const anchor = getAnchor(p.anchorId);
        if (anchor) drawLine(`a-${p.id}`, pos, anchor);
      }
      if (p.entangledWith !== null && p.id < p.entangledWith) {
        const other = sample.players.find((q) => q.id === p.entangledWith);
        if (other && !other.eliminated) {
          const otherPos = positions.get(other.id);
          if (otherPos) drawLine(`e-${p.id}-${other.id}`, pos, otherPos);
        }
      }
    }

    for (const [key, line] of this.linkLines) {
      if (active.has(key)) continue;
      this.scene.remove(line);
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
      this.linkLines.delete(key);
    }
  }

  /** 高亮服务端判定的最优先可缠绕目标 */
  private syncWindHint(sample: SnapshotMessage, dt: number) {
    this.targetHighlight.update(dt);
    const self = this.localState;
    const hint = self?.windHint ?? null;
    if (!self || !hint) {
      this.targetHighlight.hide();
      this.windHintLabel = null;
      return;
    }

    if (hint.kind === 'player') {
      const target = sample.players.find((p) => p.id === hint.id);
      if (!target || target.eliminated) {
        this.targetHighlight.hide();
        this.windHintLabel = null;
        return;
      }
      const size = Math.max(0.85, target.diameter + 0.55);
      this.targetHighlight.show(target.x, target.y, target.z, size, 0xff9f80);
      const state = self.entangledWith === target.id ? '缠绕中' : '露出线头';
      this.windHintLabel = `可缠绕：${target.name}（${state}）`;
      return;
    }

    if (hint.kind === 'yarn') {
      const yarn = sample.yarns.find((y) => y.id === hint.id);
      if (!yarn) {
        this.targetHighlight.hide();
        this.windHintLabel = null;
        return;
      }
      this.targetHighlight.show(yarn.x, yarn.y + 0.06, yarn.z, 0.65, 0x8fe3ff);
      this.windHintLabel = `可缠绕：毛线 ${(hint.len ?? yarn.len).toFixed(1)} m`;
      return;
    }

    const anchor = getAnchor(hint.id);
    if (!anchor) {
      this.targetHighlight.hide();
      this.windHintLabel = null;
      return;
    }
    this.targetHighlight.show(anchor.x, anchor.y, anchor.z, 0.55, 0xffd166);
    this.windHintLabel = `可缠绕：${anchorName(anchor)}（末根 ${(self?.lastStrand ?? 0).toFixed(1)} m）`;
  }

  private updateHUD(dt: number) {
    const self = this.localState;
    this.hud.setTimer(this.latest.timeLeft);
    this.hud.setExposed(!!self && self.exposed && !self.eliminated);

    this.hud.setCats(
      snapshotCats(this.latest).map((cat) => ({
        state: cat.state,
        label: catStateLabel(cat.state),
        stunLeft: cat.stunLeft ?? 0,
        fatigue: cat.fatigue ?? 0,
        x: cat.x,
        z: cat.z,
      })),
    );
    const localPos = this.localBall?.position;
    const radarX = localPos ? localPos.x : self?.x;
    const radarZ = localPos ? localPos.z : self?.z;
    if (radarX !== undefined && radarZ !== undefined) {
      this.hud.setRadar(radarX, radarZ, this.controls.yaw);
    }
    if (self) {
      this.hud.setGrowth(self.diameter, SOLO.cat.stun.diameter);
      this.hud.setNoise(self.noiseRatio ?? 0, self.noiseRadius ?? 0);
      const casting = self.casting
        ? { type: self.casting.type, t: self.casting.progress * CONFIG.skills[self.casting.type].cast }
        : null;
      const cutUsable =
        !self.eliminated &&
        (self.exposed || self.entangledWith !== null || self.anchorId !== null);
      this.hud.setSkills(casting, self.cooldowns, cutUsable, self.anchorId !== null);
      this.hud.set(
        self.diameter,
        self.yarn,
        this.localBall?.speed ?? 0,
        this.fps,
        self.strandCount,
        self.lastStrand,
      );
    } else {
      this.hud.setSkills(null, { tighten: 0, relax: 0, wind: 0, cut: 0 }, false, false);
    }
    this.hud.setWindTarget(this.windHintLabel);
    for (const toast of this.toasts) toast.life -= dt;
    while (this.toasts[0]?.life <= 0) this.toasts.shift();
    this.hud.setToasts(this.toasts);
  }

  private addToast(text: string) {
    if (this.toasts.length >= 6) this.toasts.shift();
    this.toasts.push({ text, life: 2.4 });
  }

  private onEnd(ranking: PlayerRanking[], reason: 'time' | 'last' | 'cats') {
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
    const title = reason === 'cats' ? '撞晕了所有猫！' : winner ? '你赢了' : reason === 'time' ? '时间到' : '本局结束';
    this.hud.showEnd(title, rows);
  }

  private onResize = () => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}
