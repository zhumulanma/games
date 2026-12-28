/** 服务端游戏房间：30 Hz 权威物理与规则，15 Hz 快照 */

import { WebSocket } from 'ws';
import RAPIER from '@dimforge/rapier3d-compat';
import type {
  EndMessage,
  EventMessage,
  InputMessage,
  MatchPhase,
  PlayerSnapshot,
  SkillType,
  SnapshotMessage,
  WelcomeMessage,
  WindHint,
} from '../shared/protocol';
import { BallPhysics, type PlayerInput, type Vector3 } from '../shared/ballPhysics';
import { RoomPhysics } from '../shared/roomPhysics';
import { CONFIG, clamp, maxSpeedOf, randInt } from '../config';
import { SOLO } from '../config.solo';
import { ServerCat, type CatNoise, type CatTarget } from './cat';
import { ServerPushItems } from './pushItems';
import { ServerYarns, type ServerYarn } from './yarns';
import { deeplyWedged, rescueToFreeSpot } from '../shared/stuck';
import { ANCHORS, getAnchor, type AnchorDef } from '../shared/anchors';
import { applyAnchorConstraint, applyEntangleConstraint, hasLineOfSight } from '../shared/tether';

const DT = 1 / 30;
const SKILLS: SkillType[] = ['tighten', 'relax', 'wind', 'cut'];
const SKILL_CAST: Record<SkillType, number> = {
  tighten: CONFIG.skills.tighten.cast,
  relax: CONFIG.skills.relax.cast,
  wind: CONFIG.skills.wind.cast,
  cut: CONFIG.skills.cut.cast,
};
const SKILL_CD: Record<SkillType, number> = {
  tighten: CONFIG.skills.tighten.cd,
  relax: CONFIG.skills.relax.cd,
  wind: CONFIG.skills.wind.cd,
  cut: CONFIG.skills.cut.cd,
};
const ZERO_INPUT: PlayerInput = { moveX: 0, moveY: 0, yaw: 0, tighten: false, relax: false, wind: false, cut: false };

export interface ClientConnection extends CatTarget {
  ws: WebSocket;
  playerId: number;
  name: string;
  color: number;
  ball: BallPhysics;
  lastInputSeq: number;
  ackedSeq: number;
  input: PlayerInput;
  exposed: boolean;
  held: boolean;
  eliminated: boolean;
  stun: number;
  casting: { type: SkillType; t: number } | null;
  cds: Record<SkillType, number>;
  lastHeld: Record<SkillType, boolean>;
  exposeCd: number;
  bumpCd: number;
  /** 正在与谁缠绕（对称关系） */
  entangledWith: ClientConnection | null;
  /** 当前连接的挂点与绳长 */
  anchorId: number | null;
  anchorRope: number;
  /** 本次缠绕读条锁定的目标 */
  windLock: { target: ClientConnection | null; yarn: ServerYarn | null; anchor: AnchorDef | null } | null;
  stuckT: number;
  lastPosition: Vector3;
  /** 滚动撞晕猫的冷却 */
  stunHitCd: number;
  /** 本帧滚动噪音（用于 HUD 与猫 AI） */
  noiseX: number;
  noiseZ: number;
  noiseRadius: number;
  noiseRatio: number;
}

export class GameRoom {
  readonly code: string;
  readonly clients: ClientConnection[] = [];
  readonly physics: RAPIER.World;
  readonly room: RoomPhysics;
  readonly yarns: ServerYarns;
  readonly cats: ServerCat[];
  readonly pushItems: ServerPushItems;

  get cat(): ServerCat {
    return this.cats[0];
  }

  phase: MatchPhase = 'lobby';
  hostId = 0;
  timeLeft = CONFIG.match.duration;

  private tick = 0;
  private interval: NodeJS.Timeout | null = null;
  private nextPlayerId = 1;

  constructor(code: string) {
    this.code = code;
    this.physics = new RAPIER.World({ x: 0, y: CONFIG.world.gravity, z: 0 });
    this.physics.timestep = DT;
    this.room = new RoomPhysics(this.physics);
    this.yarns = new ServerYarns(this.room);

    // 房间内随机 2~3 只猫；休息点自动避开所有玩家出生点，防止开局与玩家重叠卡住
    const catCount = Math.random() < 0.5 ? 2 : 3;
    const restSpots = this.pickCatRestSpots(catCount);
    this.cats = [];
    for (let i = 0; i < restSpots.length; i++) {
      const spot = restSpots[i];
      const cat = new ServerCat(this.physics, this.room, i, { x: spot.x, z: spot.z });
      this.setupCat(cat);
      this.cats.push(cat);
    }
    this.pushItems = new ServerPushItems(this.physics, this.room);
  }

  /** 为猫挑选空地休息点：远离全部玩家出生点与彼此，避免开局与玩家胶囊重叠 */
  private pickCatRestSpots(count: number): { x: number; z: number }[] {
    const W = CONFIG.world.width;
    const D = CONFIG.world.depth;
    const radius = SOLO.cat.agentRadius + 0.15;
    const picked: { x: number; z: number }[] = [];
    const maxCount = Math.max(1, Math.min(count, 3));

    for (let ring = 0; ring < 2 && picked.length < maxCount; ring++) {
      const minSpawnGap = ring === 0 ? 2.0 : 1.4;
      const minSelfGap = ring === 0 ? 2.6 : 1.6;
      for (let x = 1.4; x <= W - 1.4 && picked.length < maxCount; x += 0.8) {
        for (let z = 1.4; z <= D - 1.4 && picked.length < maxCount; z += 0.8) {
          if (!this.room.isFreeForCat(x, z, radius)) continue;
          if (this.room.spawnPoints.some((s) => Math.hypot(s.x - x, s.z - z) < minSpawnGap)) continue;
          if (picked.some((s) => Math.hypot(s.x - x, s.z - z) < minSelfGap)) continue;
          picked.push({ x, z });
        }
      }
    }
    if (picked.length === 0) picked.push({ x: 2.4, z: 6.0 });
    return picked;
  }

  private setupCat(cat: ServerCat) {
    cat.onCatch = (p) => {
      const client = p as ClientConnection;
      client.held = true;
      client.casting = null;
      client.windLock = null;
      client.ball.beginHold();
      this.breakAllLinks(client);
      this.cancelIncomingWind(client);
      this.toast(`${client.name} 被猫抓住了`, 'warning');
    };
    cat.onPlayTick = (p, catPos, t, yaw) => {
      const cycle = t % 2.5;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const sx = Math.cos(yaw);
      const sz = -Math.sin(yaw);
      let forward: number;
      let side: number;
      let lift: number;
      if (cycle < 0.8) {
        forward = 0.44;
        side = 0;
        lift = Math.abs(Math.sin(t * 12)) * 0.2;
      } else if (cycle < 1.65) {
        const u = (cycle - 0.8) / 0.85;
        forward = 0.44 + u * 0.1;
        side = 0;
        lift = Math.sin(u * Math.PI) * 0.7;
      } else {
        const u = cycle - 1.65;
        forward = 0.5;
        side = Math.sin(u * 7) * 0.42;
        lift = Math.abs(Math.sin(u * 9)) * 0.05;
      }
      const m = p.ball.radius + 0.05;
      p.ball.setHeldPosition(
        Math.min(CONFIG.world.width - m, Math.max(m, catPos.x + fx * forward + sx * side)),
        catPos.y + p.ball.radius + 0.05 + lift,
        Math.min(CONFIG.world.depth - m, Math.max(m, catPos.z + fz * forward + sz * side)),
      );
    };
    cat.onPlayEnd = (p, catPos, wasExposed) =>
      this.onCatPlayEnd(p as ClientConnection, catPos, wasExposed);
  }

  get isEmpty(): boolean {
    return this.clients.length === 0;
  }

  get canJoin(): boolean {
    return this.phase === 'lobby' && this.clients.length < 6;
  }

  addClient(ws: WebSocket, rawName: string): number {
    if (this.phase !== 'lobby') throw new Error('本局已经开始');
    if (this.clients.length >= 6) throw new Error('房间已满');

    const playerId = this.nextPlayerId++;
    const colors = [0xd7263d, 0x2f7fd6, 0x35b06a, 0xb46ad9, 0xe0a52b, 0xe06b2b];
    const spawn = this.room.spawnPoints[this.clients.length];
    const name = (rawName.trim() || `玩家${playerId}`).slice(0, 12);
    const client: ClientConnection = {
      ws,
      playerId,
      name,
      color: colors[(playerId - 1) % colors.length],
      ball: new BallPhysics(this.physics, spawn),
      lastInputSeq: 0,
      ackedSeq: 0,
      input: { ...ZERO_INPUT },
      exposed: false,
      held: false,
      eliminated: false,
      stun: 0,
      casting: null,
      cds: { tighten: 0, relax: 0, wind: 0, cut: 0 },
      lastHeld: { tighten: false, relax: false, wind: false, cut: false },
      exposeCd: 0,
      bumpCd: 0,
      entangledWith: null,
      anchorId: null,
      anchorRope: 0,
      windLock: null,
      stuckT: 0,
      lastPosition: { ...spawn },
      stunHitCd: 0,
      noiseX: spawn.x,
      noiseZ: spawn.z,
      noiseRadius: 0,
      noiseRatio: 0,
    };
    this.clients.push(client);
    this.yarns.setPlayerCount(this.clients.length);
    if (!this.hostId) this.hostId = playerId;
    this.toast(`${name} 加入房间`, 'info');
    this.broadcastSnapshot();
    return playerId;
  }

  removeClient(playerId: number) {
    const idx = this.clients.findIndex((c) => c.playerId === playerId);
    if (idx < 0) return;
    const [client] = this.clients.splice(idx, 1);
    this.yarns.setPlayerCount(this.clients.length);
    this.breakAllLinks(client);
    this.cancelIncomingWind(client);
    client.eliminated = true;
    client.ball.destroy();
    this.toast(`${client.name} 离开了房间`, 'info');

    if (this.hostId === playerId) this.hostId = this.clients[0]?.playerId ?? 0;
    if (this.phase === 'running' && this.clients.length > 0) {
      const alive = this.clients.filter((c) => !c.eliminated);
      if (alive.length <= 1) this.endMatch('last');
    }
    if (!this.isEmpty && this.phase !== 'ended') this.broadcastSnapshot();
  }

  handleInput(playerId: number, msg: InputMessage) {
    const client = this.clients.find((c) => c.playerId === playerId);
    if (!client || client.eliminated || this.phase !== 'running') return;
    if (!Number.isFinite(msg.seq) || msg.seq <= client.lastInputSeq) return;

    let moveX = clamp(Number.isFinite(msg.moveX) ? msg.moveX : 0, -1, 1);
    let moveY = clamp(Number.isFinite(msg.moveY) ? msg.moveY : 0, -1, 1);
    const moveLen = Math.hypot(moveX, moveY);
    if (moveLen > 1) {
      moveX /= moveLen;
      moveY /= moveLen;
    }
    client.lastInputSeq = Math.floor(msg.seq);
    client.input = {
      moveX,
      moveY,
      yaw: Number.isFinite(msg.yaw) ? msg.yaw : 0,
      tighten: !!msg.skills?.tighten,
      relax: !!msg.skills?.relax,
      wind: !!msg.skills?.wind,
      cut: !!msg.skills?.cut,
    };
  }

  start() {
    if (this.interval) return;
    this.interval = setInterval(() => {
      this.tick++;
      if (this.phase === 'running') this.step();
      if (this.tick % 2 === 0) this.broadcastSnapshot();
    }, 1000 * DT);
  }

  startMatch(playerId: number) {
    if (this.phase !== 'lobby' || playerId !== this.hostId) return;
    if (this.clients.length < 2) {
      this.toast('至少需要 2 名玩家才能开始', 'warning', playerId);
      return;
    }
    this.phase = 'running';
    this.timeLeft = CONFIG.match.duration;
    this.tick = 0;
    for (const c of this.clients) {
      c.input = { ...ZERO_INPUT };
      c.windLock = null;
      c.stunHitCd = 0;
      c.noiseRadius = 0;
      c.noiseRatio = 0;
    }
    this.toast('游戏开始！', 'success');
    this.broadcastSnapshot();
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  getWelcome(playerId: number): WelcomeMessage {
    return {
      type: 'welcome',
      playerId,
      hostId: this.hostId,
      roomCode: this.code,
      phase: this.phase,
      tick: this.tick,
      timeLeft: this.timeLeft,
      players: this.getPlayerSnapshots(),
      yarns: this.yarns.snapshots(),
      cat: this.cat.snapshot(),
      cats: this.getCatSnapshots(),
      props: this.pushItems.snapshots(),
      mopDown: this.room.mopDown,
    };
  }

  private getCatSnapshots() {
    return this.cats.map((c) => c.snapshot());
  }

  private step() {
    for (const client of this.clients) {
      if (!client.eliminated) {
        this.tickPlayer(client, client.input, DT);
        client.ackedSeq = client.lastInputSeq;
      }
    }

    const before = this.clients.map((c) => (c.eliminated ? 0 : c.ball.speed));
    const groundedBefore = this.clients.map((c) => !c.eliminated && c.ball.grounded);
    this.physics.step();
    for (let i = 0; i < this.clients.length; i++) {
      const client = this.clients[i];
      if (!client.eliminated) this.checkImpact(client, before[i]);
    }
    this.checkBumpSteal();
    this.applyLinkConstraints();

    this.fixStuck(DT);
    const noises = this.updateNoise(before, groundedBefore);
    for (const cat of this.cats) cat.update(DT, this.clients, noises);
    for (const cat of this.cats) cat.separateFrom(this.cats);
    this.checkCatContacts(before, groundedBefore);
    this.pushItems.update(DT, this.cats, this.clients.filter((c) => !c.eliminated && !c.held), (_cat, wasSleeping) => {
      const allDown = this.cats.every((c) => c.isStunned);
      this.toast(
        allDown
          ? '小物件砸晕了最后一只猫！'
          : wasSleeping
            ? '睡梦中小物件砸晕了一只猫！'
            : '高处掉下的小物件砸晕了一只猫！',
        'warning',
      );
    });
    this.yarns.update(DT);
    this.checkKnockable();
    this.timeLeft = Math.max(0, this.timeLeft - DT);

    if (this.cats.length > 0 && this.cats.every((c) => c.isStunned)) {
      this.endMatch('cats');
      return;
    }
    if (this.timeLeft <= 0) {
      this.endMatch('time');
      return;
    }
    const alive = this.clients.filter((c) => !c.eliminated);
    if (this.clients.length > 1 && alive.length <= 1) this.endMatch('last');
  }

  /** 计算每名玩家的滚动噪音，并供猫 AI 与 HUD 使用 */
  private updateNoise(beforeSpeeds: number[], groundedBefore: boolean[]): CatNoise[] {
    const n = SOLO.cat.noise;
    const noises: CatNoise[] = [];
    for (let i = 0; i < this.clients.length; i++) {
      const c = this.clients[i];
      c.noiseRadius = 0;
      c.noiseRatio = 0;
      if (c.eliminated || c.held) continue;
      const pos = c.ball.position;
      c.noiseX = pos.x;
      c.noiseZ = pos.z;
      if (!groundedBefore[i]) continue;
      const t = clamp((beforeSpeeds[i] - n.quietSpeed) / (n.maxSpeed - n.quietSpeed), 0, 1);
      c.noiseRadius = n.maxRadius * t;
      c.noiseRatio = t;
      if (c.noiseRadius > 0.01) {
        noises.push({
          x: pos.x,
          z: pos.z,
          radius: c.noiseRadius,
          big: c.ball.diameter >= SOLO.cat.stun.diameter,
        });
      }
    }
    return noises;
  }

  /** 大球贴地滚动撞到猫：撞晕；否则睡眠猫被惊醒 */
  private checkCatContacts(beforeSpeeds: number[], groundedBefore: boolean[]) {
    const stunCfg = SOLO.cat.stun;
    for (let i = 0; i < this.clients.length; i++) {
      const p = this.clients[i];
      if (p.eliminated || p.held) continue;
      const bp = p.ball.position;
      const speed = beforeSpeeds[i];
      const grounded = groundedBefore[i];
      const big = p.ball.diameter >= stunCfg.diameter;
      const canStunNow = big && speed >= stunCfg.minSpeed && grounded && p.anchorId === null;

      for (const cat of this.cats) {
        const cp = cat.position;
        const dx = bp.x - cp.x;
        const dz = bp.z - cp.z;
        const dist = Math.hypot(dx, dz);
        const dy = bp.y - p.ball.radius - cp.y;
        const reach = p.ball.radius + cat.bodyRadius;
        if (dist > reach || dy > SOLO.cat.catchHeight || dy < -0.62) continue;

        if (canStunNow && p.stunHitCd <= 0 && !cat.isImmune) {
          const wasSleeping = cat.isSleeping;
          const victim = cat.playVictim as ClientConnection | null;
          if (cat.stun(stunCfg.duration)) {
            // 猫晕倒时释放嘴里正抓着的玩家
            if (victim && victim.held) {
              victim.held = false;
              victim.ball.endHold(0, 0);
            }
            p.stunHitCd = stunCfg.hitCooldown;
            const bv = p.ball.body.linvel();
            if (dist > 1e-3) {
              p.ball.body.setLinvel(
                {
                  x: bv.x * 0.35 - (dx / dist) * stunCfg.bounce,
                  y: bv.y,
                  z: bv.z * 0.35 - (dz / dist) * stunCfg.bounce,
                },
                true,
              );
            } else {
              p.ball.body.setLinvel({ x: bv.x * 0.3, y: bv.y, z: bv.z * 0.3 }, true);
            }
            const allDown = this.cats.every((c) => c.isStunned);
            this.toast(
              allDown
                ? `${p.name} 撞晕了最后一只猫！`
                : wasSleeping
                  ? `${p.name} 在睡梦中撞晕了一只猫！`
                  : `${p.name} 撞晕了一只猫！`,
              'success',
            );
            continue;
          }
        }

        if (cat.isSleeping) {
          cat.startleWake({ x: bp.x, z: bp.z });
          this.toast('猫被惊醒了！', 'info', p.playerId);
        }
      }
    }
  }

  private tickPlayer(p: ClientConnection, input: PlayerInput, dt: number) {
    p.exposeCd = Math.max(0, p.exposeCd - dt);
    p.bumpCd = Math.max(0, p.bumpCd - dt);
    p.stunHitCd = Math.max(0, p.stunHitCd - dt);
    for (const k of SKILLS) p.cds[k] = Math.max(0, p.cds[k] - dt);

    if (p.held) return;
    if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);

    if (!p.eliminated && p.anchorId !== null && this.canAct(p)) {
      if (input.tighten) this.reelAnchor(p, dt);
      else if (input.relax) this.relaxAnchor(p, dt);
    }

    if (this.canAct(p)) {
      this.tickSkills(p, input, dt);
    } else if (p.casting) {
      if (p.casting.type === 'wind') p.windLock = null;
      p.casting = null;
    }

    if (p.eliminated) return;
    if (this.canAct(p) && p.casting?.type === 'wind') {
      p.ball.spinInPlace();
    } else {
      const castingScale = p.casting ? CONFIG.exposure.castingMoveScale : 1;
      const entangledScale = p.entangledWith ? CONFIG.entangle.moveScale : 1;
      const scale = Math.min(castingScale, entangledScale);
      p.ball.update(
        dt,
        this.canAct(p) ? input : ZERO_INPUT,
        scale,
        p.anchorId !== null ? CONFIG.anchor.swingAirControl : undefined,
      );
    }
  }

  private canAct(p: ClientConnection): boolean {
    return !p.eliminated && !p.held && p.stun <= 0;
  }

  private reelAnchor(p: ClientConnection, dt: number) {
    const anchor = p.anchorId !== null ? getAnchor(p.anchorId) : undefined;
    if (!anchor) {
      this.breakAnchor(p);
      return;
    }
    const minRope = p.ball.radius + CONFIG.anchor.minRopeMargin;
    if (p.anchorRope > minRope) {
      p.anchorRope = Math.max(minRope, p.anchorRope - CONFIG.anchor.ropeSpeed * dt);
    }
  }

  /** 挂点放线：慢慢拉开与挂点的距离，绳长不超过末根毛线长度 */
  private relaxAnchor(p: ClientConnection, dt: number) {
    const anchor = p.anchorId !== null ? getAnchor(p.anchorId) : undefined;
    if (!anchor) {
      this.breakAnchor(p);
      return;
    }
    const maxRope = p.ball.lastStrandLen;
    if (p.anchorRope < maxRope) {
      p.anchorRope = Math.min(maxRope, p.anchorRope + CONFIG.anchor.ropeSpeed * dt);
    }
  }

  private canUseCut(p: ClientConnection): boolean {
    return !p.eliminated && (p.exposed || p.entangledWith !== null || p.anchorId !== null);
  }

  private tickSkills(p: ClientConnection, input: PlayerInput, dt: number) {
    const held: Record<SkillType, boolean> = {
      tighten: input.tighten,
      relax: input.relax,
      wind: input.wind,
      cut: input.cut,
    };
    const pressed: Record<SkillType, boolean> = {
      tighten: held.tighten && !p.lastHeld.tighten,
      relax: false,
      wind: held.wind && !p.lastHeld.wind,
      cut: held.cut && !p.lastHeld.cut,
    };
    for (const k of SKILLS) p.lastHeld[k] = held[k];

    const c = p.casting;
    if (c) {
      // 技能点击后即持续读条，松开手指不会中断
      if (!this.canAct(p)) {
        if (c.type === 'wind') p.windLock = null;
        p.casting = null;
        return;
      }
      if (c.type === 'wind' && !this.windLockValid(p)) {
        p.windLock = null;
        p.casting = null;
        return;
      }
      c.t += dt;
      if (c.t >= SKILL_CAST[c.type]) {
        p.casting = null;
        p.cds[c.type] = SKILL_CD[c.type];
        this.resolveSkill(p, c.type);
      }
      return;
    }
    for (const k of SKILLS) {
      if (k === 'relax') continue; // 放松仅在挂点状态下按住生效，不读条
      if (!held[k] || p.cds[k] > 0) continue;
      if (k === 'cut' && !this.canUseCut(p)) continue;
      if (p.anchorId !== null && k !== 'cut') continue;
      if (k === 'wind') {
        const info = this.findWindTarget(p);
        if (!info.target && !info.yarn && !info.anchor) {
          if (pressed.wind) {
            this.toast('距离太远：靠近毛线、露线头的玩家或挂点', 'info', p.playerId);
          }
          continue;
        }
        p.windLock = info;
      }
      p.casting = { type: k, t: 0 };
      break;
    }
  }

  private windLockValid(p: ClientConnection): boolean {
    const lock = p.windLock;
    if (!lock) return false;
    if (lock.target) return !lock.target.eliminated && !lock.target.held;
    if (lock.yarn) return this.yarns.items.includes(lock.yarn);
    if (lock.anchor) return this.canAttachAnchor(p, lock.anchor);
    return false;
  }

  private resolveSkill(p: ClientConnection, type: SkillType) {
    if (type === 'relax') return; // 放松是按住放线，不在这里结算
    if (type === 'tighten') {
      if (p.anchorId !== null) return;
      const wasExposed = p.exposed;
      p.exposed = false;
      if (wasExposed) this.toast(`${p.name} 收紧了线头`, 'info');
      return;
    }
    if (type === 'cut') {
      this.resolveCut(p);
      return;
    }
    this.resolveWind(p);
  }

  private resolveCut(p: ClientConnection) {
    if (p.eliminated) return;
    const linked = p.entangledWith !== null || p.anchorId !== null;
    this.breakEntangle(p);
    this.breakAnchor(p);
    p.exposed = false;

    const lost = p.ball.takeOuterStrand(true);
    if (lost > 0) {
      if (!linked) this.yarns.spawnExact(lost, p.ball.position);
      this.toast(`${p.name} 断开了 ${lost.toFixed(1)} m 毛线`, 'info');
    }
    if (p.ball.strands.length === 0) this.eliminate(p);
  }

  private resolveWind(p: ClientConnection) {
    const locked = p.windLock;
    p.windLock = null;
    let target: ClientConnection | null = null;
    let yarn: ServerYarn | null = null;
    let anchor: AnchorDef | null = null;

    if (locked) {
      if (locked.target && !locked.target.eliminated) target = locked.target;
      if (locked.yarn && this.yarns.items.includes(locked.yarn)) yarn = locked.yarn;
      if (locked.anchor && this.canAttachAnchor(p, locked.anchor)) anchor = locked.anchor;
    } else {
      const info = this.findWindTarget(p);
      target = info.target;
      yarn = info.yarn;
      anchor = info.anchor;
    }

    if (target) {
      this.resolvePlayerWind(p, target);
      return;
    }
    if (yarn) {
      p.ball.addStrand(yarn.len);
      this.yarns.remove(yarn);
      this.toast(`${p.name} 捡到 ${yarn.len.toFixed(1)} m 毛线`, 'success');
      return;
    }
    if (anchor) {
      this.resolveAnchorWind(p, anchor);
    }
  }

  private resolvePlayerWind(p: ClientConnection, target: ClientConnection) {
    if (target === p || target.eliminated || target.held) return;
    if (p.entangledWith && p.entangledWith !== target) return;
    if (target.entangledWith && target.entangledWith !== p) {
      this.toast(`${target.name} 已被其他人缠绕`, 'info', p.playerId);
      return;
    }
    if (target.anchorId !== null) this.breakAnchor(target);

    if (p.entangledWith !== target) {
      p.entangledWith = target;
      target.entangledWith = p;
      this.toast(`${p.name} 缠住了 ${target.name}`, 'info');
    }

    if (p.ball.diameter + 1e-6 >= target.ball.diameter + CONFIG.skills.wind.stealGap) {
      const lost = target.ball.takeOuterStrand(true);
      if (lost > 0) {
        p.ball.addStrand(lost);
        this.toast(`${p.name} 从 ${target.name} 身上缠走 ${lost.toFixed(1)} m`, 'warning');
        if (target.ball.strands.length === 0) this.eliminate(target);
      }
    } else {
      this.toast(
        `${p.name} 直径不足（需比 ${target.name} 大 ${CONFIG.skills.wind.stealGap.toFixed(1)} m），缠不动`,
        'warning',
      );
    }
  }

  private resolveAnchorWind(p: ClientConnection, anchor: AnchorDef) {
    if (p.anchorId !== null || p.entangledWith !== null) return;
    if (!this.canAttachAnchor(p, anchor)) {
      this.toast('距离太远或被遮挡，缠不到挂点', 'info', p.playerId);
      return;
    }
    p.anchorId = anchor.id;
    // 初始绳长取当前距离（拉直状态）：按住「放松」可慢慢放线拉开，「缩紧」收线拉近
    const dist = Math.hypot(
      anchor.x - p.ball.position.x,
      anchor.y - p.ball.position.y,
      anchor.z - p.ball.position.z,
    );
    const minRope = p.ball.radius + CONFIG.anchor.minRopeMargin;
    p.anchorRope = Math.min(p.ball.lastStrandLen, Math.max(minRope, dist));
    this.toast(`${p.name} 缠住了挂点`, 'success');
  }

  private canAttachAnchor(p: ClientConnection, anchor: AnchorDef): boolean {
    const maxDist = p.ball.lastStrandLen;
    if (maxDist <= 0) return false;
    const pos = p.ball.position;
    const dist = Math.hypot(anchor.x - pos.x, anchor.y - pos.y, anchor.z - pos.z);
    if (dist > maxDist + 1e-4) return false;
    return hasLineOfSight(this.physics, pos, anchor, p.ball.body, CONFIG.anchor.rayMargin);
  }

  private findWindTarget(p: ClientConnection): {
    target: ClientConnection | null;
    yarn: ServerYarn | null;
    anchor: AnchorDef | null;
  } {
    const pos = p.ball.position;
    const EPS = 1e-4;
    let target: ClientConnection | null = null;
    let yarn: ServerYarn | null = null;
    let anchor: AnchorDef | null = null;
    let bestD = Infinity;

    // 1. 玩家（同距离时优先级最高）
    if (p.entangledWith && !p.entangledWith.eliminated) {
      const q = p.entangledWith;
      const qp = q.ball.position;
      target = q;
      bestD = Math.hypot(qp.x - pos.x, qp.y - pos.y, qp.z - pos.z);
    } else {
      const maxRange = CONFIG.skills.wind.playerRange;
      for (const q of this.clients) {
        if (q === p || q.eliminated || q.held || !q.exposed) continue;
        if (q.entangledWith && q.entangledWith !== p) continue;
        const qp = q.ball.position;
        const d = Math.hypot(qp.x - pos.x, qp.y - pos.y, qp.z - pos.z);
        if (d <= maxRange + EPS && d < bestD) {
          bestD = d;
          target = q;
        }
      }
    }

    // 2. 散落毛线：必须比玩家更近才替换
    const nearYarn = this.yarns.findNear(
      pos,
      CONFIG.yarn.windRange,
      pos.y - p.ball.radius,
    );
    if (nearYarn) {
      const d = Math.hypot(nearYarn.x - pos.x, nearYarn.y - pos.y, nearYarn.z - pos.z);
      if (d < bestD - EPS) {
        yarn = nearYarn;
        target = null;
        bestD = d;
      }
    }

    // 3. 挂点：必须比玩家/毛线更近才替换
    if (p.anchorId === null && p.entangledWith === null) {
      const maxDist = p.ball.lastStrandLen;
      if (maxDist > 0) {
        let bestA: AnchorDef | null = null;
        let bestAD = maxDist + EPS;
        for (const a of ANCHORS) {
          const d = Math.hypot(a.x - pos.x, a.y - pos.y, a.z - pos.z);
          if (d >= bestAD) continue;
          if (!hasLineOfSight(this.physics, pos, a, p.ball.body, CONFIG.anchor.rayMargin)) continue;
          bestAD = d;
          bestA = a;
        }
        if (bestA && bestAD < bestD - EPS) {
          anchor = bestA;
          target = null;
          yarn = null;
          bestD = bestAD;
        }
      }
    }

    return { target, yarn, anchor };
  }

  private applyLinkConstraints() {
    for (const p of this.clients) {
      if (p.eliminated || p.held) continue;
      if (p.anchorId !== null) {
        const a = getAnchor(p.anchorId);
        if (!a) {
          this.breakAnchor(p);
        } else {
          applyAnchorConstraint(p.ball.body, a, p.anchorRope);
        }
      }
    }

    for (let i = 0; i < this.clients.length; i++) {
      const p = this.clients[i];
      const q = p.entangledWith;
      if (p.eliminated || !q) {
        if (p.entangledWith) this.breakEntangle(p);
        continue;
      }
      if (q.eliminated || q.entangledWith !== p) {
        this.breakEntangle(p);
        continue;
      }
      const j = this.clients.indexOf(q);
      if (j < 0 || i > j) continue;
      if (p.held || q.held) {
        this.breakEntangle(p);
        continue;
      }
      applyEntangleConstraint(
        p.ball.body,
        p.ball.radius,
        q.ball.body,
        q.ball.radius,
        CONFIG.entangle.maxGap,
      );
    }
  }

  private breakEntangle(p: ClientConnection) {
    const q = p.entangledWith;
    p.entangledWith = null;
    if (!q) return;
    if (q.entangledWith === p) q.entangledWith = null;
    if (q.casting?.type === 'wind' && q.windLock?.target === p) {
      q.casting = null;
      q.windLock = null;
    }
  }

  private breakAnchor(p: ClientConnection) {
    p.anchorId = null;
    p.anchorRope = 0;
  }

  private breakAllLinks(p: ClientConnection) {
    this.breakEntangle(p);
    this.breakAnchor(p);
  }

  private cancelIncomingWind(p: ClientConnection) {
    for (const q of this.clients) {
      if (q.casting?.type === 'wind' && q.windLock?.target === p) {
        q.casting = null;
        q.windLock = null;
      }
    }
  }

  private fixStuck(dt: number) {
    for (const c of this.clients) {
      if (c.eliminated || c.held) {
        c.stuckT = 0;
        continue;
      }
      const pos = c.ball.position;
      if (pos.y > c.ball.radius + 0.12) {
        c.stuckT = 0;
        continue;
      }
      // 滚动贴地或顶墙时允许少量物理嵌入（30Hz 下可达 2cm），超过阈值才判定为真正卡住
      const wedgeTol = Math.min(0.08, Math.max(0.035, c.ball.radius * 0.22));
      const wedged =
        deeplyWedged(this.physics, c.ball.body, c.ball.radius) ||
        !this.room.ballFits(pos.x, pos.z, c.ball.radius, wedgeTol) ||
        c.ball.radius * 2 > this.room.headroomAt(pos.x, pos.z) - 0.02;
      if (!wedged) {
        c.stuckT = 0;
        continue;
      }
      c.stuckT += dt;
      if (c.stuckT < 0.35) continue;
      if (rescueToFreeSpot(c.ball.body, c.ball.radius, this.room)) {
        c.stuckT = 0;
        this.toast('从夹缝里脱身了', 'info', c.playerId);
      }
    }
  }

  private checkImpact(p: ClientConnection, before: number) {
    if (p.exposeCd > 0) return;
    const after = p.ball.speed;
    if (before > CONFIG.exposure.impactSpeed && after < before * CONFIG.exposure.impactDrop) {
      p.exposeCd = CONFIG.exposure.rollCooldown;
      if (Math.random() < CONFIG.exposure.impactChance) this.exposePlayer(p, '撞得太狠');
      return;
    }
    if (after > maxSpeedOf(p.ball.diameter) * CONFIG.exposure.overspeedRatio) {
      p.exposeCd = CONFIG.exposure.rollCooldown;
      if (Math.random() < CONFIG.exposure.overspeedChance) this.exposePlayer(p, '滚得太快');
    }
  }

  private exposePlayer(p: ClientConnection, reason: string) {
    if (p.exposed || p.eliminated) return;
    p.exposed = true;
    this.toast(`${p.name} 露出线头了（${reason}）`, 'warning');
  }

  /** 大球高速撞小球：撞散对方最外层一根毛线 */
  private checkBumpSteal() {
    for (let i = 0; i < this.clients.length; i++) {
      const a = this.clients[i];
      if (a.eliminated || a.held || a.bumpCd > 0) continue;
      for (let j = i + 1; j < this.clients.length; j++) {
        const b = this.clients[j];
        if (b.eliminated || b.held || b.bumpCd > 0) continue;
        const pa = a.ball.position;
        const pb = b.ball.position;
        if (Math.abs(pa.y - pb.y) > 0.45) continue;
        const reach = a.ball.radius + b.ball.radius + 0.04;
        const dist = Math.hypot(pa.x - pb.x, pa.z - pb.z);
        if (dist > reach || dist < 1e-3) continue;

        const big = a.ball.diameter >= b.ball.diameter ? a : b;
        const small = big === a ? b : a;
        if (big.ball.diameter < small.ball.diameter * CONFIG.match.bumpRatio) continue;

        const va = a.ball.body.linvel();
        const vb = b.ball.body.linvel();
        if (Math.hypot(va.x - vb.x, va.z - vb.z) < CONFIG.match.bumpSpeed) continue;

        const lost = small.ball.takeOuterStrand(false);
        if (lost <= 0) continue;
        if (small.anchorId !== null) this.breakAnchor(small);

        a.bumpCd = CONFIG.match.bumpCooldown;
        b.bumpCd = CONFIG.match.bumpCooldown;
        this.yarns.spawn(1, small.ball.position);
        this.toast(
          `${big.name} 撞散了 ${small.name} 的 ${lost.toFixed(1)} m 毛线`,
          'warning',
        );
      }
    }
  }

  private onCatPlayEnd(p: ClientConnection, catPos: Vector3, wasExposed: boolean) {
    let drops = 0;
    const count = wasExposed
      ? randInt(CONFIG.cat.stealExposedMin, CONFIG.cat.stealExposedMax)
      : randInt(CONFIG.cat.stealNormalMin, CONFIG.cat.stealNormalMax);
    for (let i = 0; i < count; i++) {
      if (p.ball.takeOuterStrand(true) <= 0) break;
      drops++;
    }
    const pp = p.ball.position;
    let dx = pp.x - catPos.x;
    let dz = pp.z - catPos.z;
    const l = Math.hypot(dx, dz) || 1;
    p.held = false;
    p.ball.endHold((dx / l) * 3.4, (dz / l) * 3.4);
    if (drops > 0) this.yarns.spawn(drops, pp);
    this.toast(drops > 0 ? `${p.name} 被猫抢走 ${drops} 根毛线` : `${p.name} 被猫戏弄了一番`, 'warning');
    if (p.ball.strands.length === 0) this.eliminate(p);
  }

  private eliminate(p: ClientConnection) {
    if (p.eliminated) return;
    this.breakAllLinks(p);
    this.cancelIncomingWind(p);
    p.lastPosition = { ...p.ball.position };
    p.eliminated = true;
    p.held = false;
    p.casting = null;
    p.windLock = null;
    p.exposed = false;
    p.ball.destroy();
    this.toast(`${p.name} 的毛线被抢空，出局`, 'warning');
  }

  private checkKnockable() {
    for (const p of this.clients) {
      if (p.eliminated || p.ball.speed < CONFIG.match.impactKnockSpeed) continue;
      const bp = p.ball.position;
      for (const k of this.room.knockables) {
        if (!k.armed) continue;
        const d = Math.hypot(k.pos.x - bp.x, k.pos.z - bp.z);
        if (d < p.ball.radius + 0.5) {
          const dx = bp.x - k.pos.x;
          const dz = bp.z - k.pos.z;
          const dl = Math.hypot(dx, dz) || 1;
          this.room.knockDown({ x: dx / dl, y: 0, z: dz / dl });
          this.toast('拖把被撞倒了', 'info');
        }
      }
    }
  }

  private broadcastSnapshot() {
    const snapshot: SnapshotMessage = {
      type: 'snapshot',
      tick: this.tick,
      phase: this.phase,
      timeLeft: this.timeLeft,
      hostId: this.hostId,
      players: this.getPlayerSnapshots(),
      cat: this.cat.snapshot(),
      cats: this.getCatSnapshots(),
      props: this.pushItems.snapshots(),
      yarns: this.yarns.snapshots(),
      mopDown: this.room.mopDown,
    };
    this.broadcast(snapshot);
  }

  private getPlayerSnapshots(): PlayerSnapshot[] {
    return this.clients.map((c) => {
      const pos = c.eliminated ? c.lastPosition : c.ball.position;
      if (!c.eliminated) c.lastPosition = { ...pos };
      const vel = c.eliminated ? { x: 0, y: 0, z: 0 } : c.ball.velocity;
      return {
        id: c.playerId,
        name: c.name,
        color: c.color,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: vel.x,
        vy: vel.y,
        vz: vel.z,
        yarn: c.ball.yarn,
        strandCount: c.ball.strands.length,
        lastStrand: c.ball.lastStrandLen,
        diameter: c.ball.diameter,
        exposed: c.exposed,
        held: c.held,
        eliminated: c.eliminated,
        ack: c.ackedSeq,
        stun: c.stun,
        cooldowns: { ...c.cds },
        casting: c.casting ? { type: c.casting.type, progress: Math.min(1, c.casting.t / SKILL_CAST[c.casting.type]) } : null,
        entangledWith: c.entangledWith ? c.entangledWith.playerId : null,
        anchorId: c.anchorId,
        anchorRope: c.anchorRope,
        windHint: this.buildWindHint(c),
        noiseRatio: c.noiseRatio,
        noiseRadius: c.noiseRadius,
      };
    });
  }

  /** 与 findWindTarget 使用相同优先级，为客户端提供最优先目标提示 */
  private buildWindHint(c: ClientConnection): WindHint | null {
    if (c.eliminated || c.held || c.stun > 0 || c.casting || c.anchorId !== null || c.cds.wind > 0) {
      return null;
    }
    const info = this.findWindTarget(c);
    if (info.target) return { kind: 'player', id: info.target.playerId };
    if (info.yarn) return { kind: 'yarn', id: info.yarn.id, len: info.yarn.len };
    if (info.anchor) return { kind: 'anchor', id: info.anchor.id };
    return null;
  }

  private endMatch(reason: 'time' | 'last' | 'cats') {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    const ranking = this.clients
      .map((c) => ({ id: c.playerId, name: c.name, diameter: c.ball.diameter, eliminated: c.eliminated }))
      .sort((a, b) => {
        if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
        return b.diameter - a.diameter;
      });
    const message: EndMessage = { type: 'end', ranking, reason };
    this.broadcast(message);
    this.stop();
  }

  private toast(text: string, kind: EventMessage['kind'], onlyPlayer?: number) {
    const message: EventMessage = { type: 'event', text, kind };
    if (onlyPlayer !== undefined) {
      const client = this.clients.find((c) => c.playerId === onlyPlayer);
      if (client?.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify(message));
    } else {
      this.broadcast(message);
    }
  }

  private broadcast(message: SnapshotMessage | EventMessage | EndMessage) {
    const data = JSON.stringify(message);
    for (const client of this.clients) {
      if (client.ws.readyState === WebSocket.OPEN) client.ws.send(data);
    }
  }
}
