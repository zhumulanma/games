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
} from '../shared/protocol';
import { BallPhysics, type PlayerInput, type Vector3 } from '../shared/ballPhysics';
import { RoomPhysics } from '../shared/roomPhysics';
import { CONFIG, clamp, maxSpeedOf, randInt } from '../config';
import { ServerCat, type CatTarget } from './cat';
import { ServerYarns } from './yarns';
import { deeplyWedged, rescueToFreeSpot } from '../shared/stuck';

const DT = 1 / 30;
const SKILLS: SkillType[] = ['tighten', 'wind', 'cut'];
const SKILL_CAST: Record<SkillType, number> = {
  tighten: CONFIG.skills.tighten.cast,
  wind: CONFIG.skills.wind.cast,
  cut: CONFIG.skills.cut.cast,
};
const SKILL_CD: Record<SkillType, number> = {
  tighten: CONFIG.skills.tighten.cd,
  wind: CONFIG.skills.wind.cd,
  cut: CONFIG.skills.cut.cd,
};
const ZERO_INPUT: PlayerInput = { moveX: 0, moveY: 0, yaw: 0, tighten: false, wind: false, cut: false };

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
  woundBy: ClientConnection | null;
  lastHeld: Record<SkillType, boolean>;
  exposeCd: number;
  bumpCd: number;
  /** 甩线输入与冷却 */
  trap: boolean;
  lastTrap: boolean;
  /** 上一帧「断开」输入（未被缠住时会丢诱饵） */
  lastCut: boolean;
  teaseCd: number;
  stuckT: number;
  lastPosition: Vector3;
}

export class GameRoom {
  readonly code: string;
  readonly clients: ClientConnection[] = [];
  readonly physics: RAPIER.World;
  readonly room: RoomPhysics;
  readonly yarns: ServerYarns;
  readonly cat: ServerCat;

  phase: MatchPhase = 'lobby';
  hostId = 0;
  timeLeft = CONFIG.match.duration;

  private tick = 0;
  private interval: NodeJS.Timeout | null = null;
  private nextPlayerId = 1;
  private nextTeaseId = 1;
  private readonly traps: { id: number; x: number; z: number; life: number }[] = [];
  private readonly decoys: { id: number; x: number; z: number; life: number }[] = [];

  constructor(code: string) {
    this.code = code;
    this.physics = new RAPIER.World({ x: 0, y: CONFIG.world.gravity, z: 0 });
    this.physics.timestep = DT;
    this.room = new RoomPhysics(this.physics);
    this.yarns = new ServerYarns(this.room);
    this.cat = new ServerCat(this.physics, this.room);

    this.cat.onCatch = (p) => {
      const client = p as ClientConnection;
      client.held = true;
      client.casting = null;
      client.ball.beginHold();
      this.breakIncomingWind(client);
      this.clearWindLink(client);
      // 被抓住时刷新「断开」冷却，保证能立刻丢诱饵自救
      client.cds.cut = 0;
      client.lastCut = false;
      this.toast(`${client.name} 被猫抓住了`, 'warning');
    };
    this.cat.onPlayTick = (p, catPos, t, yaw) => {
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
    this.cat.onPlayEnd = (p, catPos, wasExposed) =>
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
      cds: { tighten: 0, wind: 0, cut: 0 },
      woundBy: null,
      lastHeld: { tighten: false, wind: false, cut: false },
      exposeCd: 0,
      bumpCd: 0,
      trap: false,
      lastTrap: false,
      lastCut: false,
      teaseCd: 0,
      stuckT: 0,
      lastPosition: { ...spawn },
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
    this.clearWindLink(client);
    for (const other of this.clients) {
      if (other.woundBy === client) other.woundBy = null;
    }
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
      wind: !!msg.skills?.wind,
      cut: !!msg.skills?.cut,
    };
    client.trap = !!msg.trap;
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
    this.traps.length = 0;
    this.decoys.length = 0;
    for (const c of this.clients) {
      c.input = { ...ZERO_INPUT };
      c.trap = false;
      c.lastTrap = false;
      c.lastCut = false;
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
      mopDown: this.room.mopDown,
      traps: this.traps.map((t) => ({ id: t.id, x: t.x, z: t.z })),
      decoys: this.decoys.map((d) => ({ id: d.id, x: d.x, z: d.z })),
    };
  }

  private step() {
    for (const client of this.clients) {
      if (!client.eliminated) {
        this.tickPlayer(client, client.input, DT);
        client.ackedSeq = client.lastInputSeq;
      }
    }

    const before = this.clients.map((c) => (c.eliminated ? 0 : c.ball.speed));
    this.physics.step();
    for (let i = 0; i < this.clients.length; i++) {
      const client = this.clients[i];
      if (!client.eliminated) this.checkImpact(client, before[i]);
    }
    this.checkBumpSteal();

    this.fixStuck(DT);
    this.cat.update(DT, this.clients);
    this.updateTeaseObjects(DT);
    this.yarns.update(DT);
    this.checkKnockable();
    this.timeLeft = Math.max(0, this.timeLeft - DT);

    if (this.timeLeft <= 0) {
      this.endMatch('time');
      return;
    }
    const alive = this.clients.filter((c) => !c.eliminated);
    if (this.clients.length > 1 && alive.length <= 1) this.endMatch('last');
  }

  private tickPlayer(p: ClientConnection, input: PlayerInput, dt: number) {
    p.exposeCd = Math.max(0, p.exposeCd - dt);
    p.bumpCd = Math.max(0, p.bumpCd - dt);
    p.teaseCd = Math.max(0, p.teaseCd - dt);
    for (const k of SKILLS) p.cds[k] = Math.max(0, p.cds[k] - dt);

    const cutPressed = input.cut && !p.lastCut;
    const trapPressed = p.trap && !p.lastTrap;
    p.lastCut = input.cut;
    p.lastTrap = p.trap;
    // 「断开」：没有露出线头时不可用；露出线头（或被猫抓住）时，
    // 被缠绕则断开连线，否则丢线团诱饵
    if (
      (cutPressed || (p.held && input.cut)) &&
      !p.eliminated &&
      !p.woundBy &&
      p.cds.cut <= 0 &&
      (p.exposed || p.held)
    ) {
      this.tryTease(p, 'decoy');
    }
    if (trapPressed && !p.eliminated && p.teaseCd <= 0) {
      this.tryTease(p, 'trap');
    }

    if (p.held) return;
    if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);
    if (this.canAct(p)) this.tickSkills(p, input, dt);
    if (this.canAct(p) && p.casting?.type === 'wind') p.ball.spinInPlace();
    else p.ball.update(dt, this.canAct(p) ? input : ZERO_INPUT, !!p.casting);
  }

  private canAct(p: ClientConnection): boolean {
    return !p.eliminated && !p.held && p.stun <= 0;
  }

  private tickSkills(p: ClientConnection, input: PlayerInput, dt: number) {
    const held: Record<SkillType, boolean> = {
      tighten: input.tighten,
      wind: input.wind,
      cut: input.cut,
    };
    const pressed: Record<SkillType, boolean> = {
      tighten: held.tighten && !p.lastHeld.tighten,
      wind: held.wind && !p.lastHeld.wind,
      cut: held.cut && !p.lastHeld.cut,
    };
    for (const k of SKILLS) p.lastHeld[k] = held[k];

    const c = p.casting;
    if (c) {
      // 技能点击后即持续读条，松开手指不会中断
      if (!this.canAct(p)) {
        if (c.type === 'wind') this.clearWindLink(p);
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
      if (!held[k] || p.cds[k] > 0) continue;
      if (k === 'cut' && !p.woundBy) continue;
      if (k === 'wind') {
        const target = this.findWindTarget(p);
        const yarn = this.yarns.findNear(
        p.ball.position,
        CONFIG.yarn.windRange,
        p.ball.position.y - p.ball.radius,
      );
        if (!target && !yarn) {
          if (pressed.wind) this.toast('距离太远：靠近地上毛线或露线头的玩家', 'info', p.playerId);
          continue;
        }
        if (target) target.woundBy = p;
      }
      p.casting = { type: k, t: 0 };
      break;
    }
  }

  private resolveSkill(p: ClientConnection, type: SkillType) {
    if (type === 'tighten') {
      p.exposed = false;
      if (p.woundBy) {
        const attacker = p.woundBy;
        p.woundBy = null;
        attacker.casting = null;
        attacker.stun = 0.4;
        this.toast(`${p.name} 挣脱了缠绕`, 'success');
      }
      return;
    }
    if (type === 'cut') {
      const attacker = p.woundBy;
      if (!attacker) return;
      p.woundBy = null;
      attacker.casting = null;
      attacker.stun = CONFIG.skills.cut.attackerStun;
      const lost = p.ball.takeOuterStrand(false);
      if (lost > 0) this.yarns.spawn(1, p.ball.position);
      this.toast(`${p.name} 断开了最外层毛线`, 'info');
      return;
    }
    this.resolveWind(p);
  }

  private resolveWind(p: ClientConnection) {
    this.clearWindLink(p);
    const target = this.findWindTarget(p);
    if (target) {
      const ratio = p.ball.diameter / target.ball.diameter;
      const tol = CONFIG.match.tieTolerance;
      if (ratio > 1 + tol) {
        const lost = target.ball.takeOuterStrand();
        if (lost > 0) {
          p.ball.addStrand(lost);
          this.toast(`${p.name} 从 ${target.name} 身上缠走 ${lost.toFixed(1)} m`, 'warning');
          if (target.ball.strands.length === 0) this.eliminate(target);
        }
      } else if (Math.abs(ratio - 1) <= tol) {
        this.pushApart(p, target);
        this.toast(`${p.name} 与 ${target.name} 直径相同，被弹开`, 'warning');
      } else {
        this.toast(`${p.name} 比目标小，缠不动`, 'warning');
      }
    } else {
      const yarn = this.yarns.findNear(
        p.ball.position,
        CONFIG.yarn.windRange,
        p.ball.position.y - p.ball.radius,
      );
      if (yarn) {
        p.ball.addStrand(yarn.len);
        this.yarns.remove(yarn);
        this.toast(`${p.name} 捡到 ${yarn.len.toFixed(1)} m 毛线`, 'success');
      }
    }
  }

  private findWindTarget(p: ClientConnection): ClientConnection | null {
    let best: ClientConnection | null = null;
    let bestD = CONFIG.skills.wind.playerRange ** 2;
    const pp = p.ball.position;
    for (const q of this.clients) {
      if (q === p || q.eliminated || !q.exposed) continue;
      const qp = q.ball.position;
      const d = (qp.x - pp.x) ** 2 + (qp.y - pp.y) ** 2 + (qp.z - pp.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    return best;
  }

  private clearWindLink(p: ClientConnection) {
    for (const q of this.clients) {
      if (q.woundBy === p) q.woundBy = null;
    }
  }

  /** 打断“正在缠绕 p”的那名玩家 */
  private breakIncomingWind(p: ClientConnection) {
    const attacker = p.woundBy;
    if (!attacker) return;
    attacker.casting = null;
    this.clearWindLink(attacker);
  }

  private pushApart(a: ClientConnection, b: ClientConnection) {
    const pa = a.ball.position;
    const pb = b.ball.position;
    let dx = pa.x - pb.x;
    let dz = pa.z - pb.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    a.ball.body.applyImpulse({ x: dx * 10, y: 3, z: dz * 10 }, true);
    b.ball.body.applyImpulse({ x: -dx * 10, y: 3, z: -dz * 10 }, true);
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
      const wedged =
        deeplyWedged(this.physics, c.ball.body, c.ball.radius) ||
        !this.room.ballFits(pos.x, pos.z, c.ball.radius) ||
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

  /** 未被缠住时按「断开」：猫近丢线团诱饵，猫远在原地布绊线 */
  private tryTease(p: ClientConnection, mode: 'decoy' | 'trap') {
    if (p.eliminated) return;
    const spent = p.ball.spendYarn(CONFIG.tease.cost);
    if (spent < CONFIG.tease.cost - 1e-3) {
      this.toast('至少留 2 根毛线才能甩线', 'info', p.playerId);
      return;
    }
    const pos = p.ball.position;

    if (mode === 'trap') {
      p.teaseCd = CONFIG.tease.cooldown;
      this.traps.push({ id: this.nextTeaseId++, x: pos.x, z: pos.z, life: CONFIG.tease.trapLife });
      this.toast('在原地布下绊线', 'success', p.playerId);
      return;
    }

    // 诱饵由「断开」触发，共用断开的冷却
    p.cds.cut = CONFIG.tease.cooldown;
    const catPos = this.cat.position;
    const dx = pos.x - catPos.x;
    const dz = pos.z - catPos.z;
    const l = Math.hypot(dx, dz) || 1;
    let tx = clamp(pos.x + (dx / l) * CONFIG.tease.decoyDist, 0.7, CONFIG.world.width - 0.7);
    let tz = clamp(pos.z + (dz / l) * CONFIG.tease.decoyDist, 0.7, CONFIG.world.depth - 0.7);
    if (!this.room.isFree(tx, tz, 0.25)) {
      tx = pos.x;
      tz = pos.z;
    }
    // 被猫抓住时丢诱饵可以，但猫正忙着玩你，不会被吸引
    if (!p.held) this.cat.lure(tx, tz);
    this.decoys.push({ id: this.nextTeaseId++, x: tx, z: tz, life: CONFIG.tease.decoyLife });
    this.toast(
      p.held ? '丢出线团，但猫正按着你，不为所动' : '丢出线团，猫被吸引住了！',
      p.held ? 'info' : 'success',
      p.playerId,
    );
  }

  private updateTeaseObjects(dt: number) {
    const catPos = this.cat.position;
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const t = this.traps[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.traps.splice(i, 1);
        continue;
      }
      if (this.cat.state === 'PLAY') continue;
      if (Math.hypot(catPos.x - t.x, catPos.z - t.z) < CONFIG.tease.trapRadius) {
        this.cat.snare();
        this.traps.splice(i, 1);
        this.toast('猫被绊线缠住了！', 'warning');
      }
    }
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      this.decoys[i].life -= dt;
      if (this.decoys[i].life <= 0) this.decoys.splice(i, 1);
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
    this.breakIncomingWind(p);
    this.clearWindLink(p);
    p.lastPosition = { ...p.ball.position };
    p.eliminated = true;
    p.held = false;
    p.casting = null;
    p.woundBy = null;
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
      yarns: this.yarns.snapshots(),
      mopDown: this.room.mopDown,
      traps: this.traps.map((t) => ({ id: t.id, x: t.x, z: t.z })),
      decoys: this.decoys.map((d) => ({ id: d.id, x: d.x, z: d.z })),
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
        diameter: c.ball.diameter,
        exposed: c.exposed,
        held: c.held,
        eliminated: c.eliminated,
        ack: c.ackedSeq,
        stun: c.stun,
        cooldowns: { ...c.cds },
        teaseCd: c.teaseCd,
        casting: c.casting ? { type: c.casting.type, progress: Math.min(1, c.casting.t / SKILL_CAST[c.casting.type]) } : null,
      };
    });
  }

  private endMatch(reason: 'time' | 'last') {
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
