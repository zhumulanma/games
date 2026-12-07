import * as THREE from 'three';
import { PLAYER, ROLES, ROOM, ROUND } from '../config';
import type { PhaseIndex } from '../config';
import { clamp, dist2D } from '../utils';
import type { DungeonRoom } from '../scene/room';
import type { Boss } from './boss';
import { staminaSpeedFactor } from './player';
import type { Player } from './player';

export interface BotContext {
  room: DungeonRoom;
  boss: Boss;
  players: Player[];
  gateOpen: boolean;
  phase: PhaseIndex;
  elapsed: number;
  /** Bot 控制洞盖（不消耗玩家操作） */
  toggleLid: (index: number, bot: Player) => void;
  /** 撤离 */
  extract: (player: Player) => void;
  /** 记分 */
  credit: (player: Player, key: 'rescues' | 'lidShares' | 'winch' | 'blocks', amount: number) => void;
  /** 食物消耗 */
  eatFood: (tableIndex: number) => boolean;
  /** 绞盘贡献 */
  addWinch: (index: number, amount: number, actor?: Player) => boolean;
  /** 医生救治击晕队友 */
  heal: (doctor: Player, victim: Player) => void;
}

type BotTask =
  | 'idle'
  | 'air'
  | 'switch'
  | 'surface'
  | 'eat'
  | 'rescue'
  | 'drag'
  | 'heal'
  | 'extract'
  | 'winch'
  | 'climbUp'
  | 'dropDown';

export class BotController {
  private player: Player;
  private task: BotTask = 'idle';
  private targetLid = -1;
  private targetTable = -1;
  private channel = 0;
  private dragTimer = 0;
  private healTimer = 0;
  private healTargetId = -1;
  private decisionTimer = 0;
  private taskTimer = 0;
  private roamTarget = new THREE.Vector3();
  private extractHold = 0;
  private stuckTimer = 0;
  private lastPos = new THREE.Vector3();

  constructor(player: Player) {
    this.player = player;
    this.lastPos.set(player.state.position.x, player.state.position.y, player.state.position.z);
    this.roamTarget.set(0, -4, 0);
  }

  update(dt: number, ctx: BotContext): void {
    const p = this.player;
    const s = p.state;
    if (!p.alive) return;
    if (s.beingDragged) return;

    if (s.mode === 'stunned' || s.mode === 'knocked' || s.mode === 'hooked') {
      if (s.draggingId !== null) {
        const victim = ctx.players.find((p) => p.state.id === s.draggingId);
        if (victim) victim.state.beingDragged = false;
        s.draggingId = null;
      }
      this.channel = 0;
      this.extractHold = 0;
      this.healTimer = 0;
      this.healTargetId = -1;
      if (this.task === 'heal') this.task = 'idle';
      return;
    }

    if (s.action) {
      this.updateAction(dt, ctx);
      return;
    }

    if (s.mode === 'floor') {
      this.updateFloor(dt, ctx);
    } else if (s.mode === 'water') {
      this.updateWater(dt, ctx);
    }

    // 卡住检测：长时间位移很小则换目标
    const moved = dist2D(s.position.x, s.position.z, this.lastPos.x, this.lastPos.z);
    this.lastPos.set(s.position.x, s.position.y, s.position.z);
    if (moved < 0.01) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 2.5) {
        this.stuckTimer = 0;
        this.task = 'idle';
        this.decisionTimer = 0;
        this.pickRoamTarget(ctx);
      }
    } else {
      this.stuckTimer = 0;
    }
  }

  // ------------------------------------------------------------------ 动作进度
  private updateAction(dt: number, ctx: BotContext): void {
    const s = this.player.state;
    s.actionTimer += dt;
    if (s.actionTimer < s.actionTotal) return;

    if (s.action === 'eat') {
      const t = this.targetTable;
      if (t >= 0 && ctx.eatFood(t)) {
        s.stamina = clamp(s.stamina + PLAYER.foodStamina * ROLES[s.role].food, 0, PLAYER.maxStamina);
      }
      s.action = null;
      s.mode = 'floor';
      s.actionTimer = 0;
      s.speed = 0;
    } else if (s.action === 'climb') {      s.mode = 'floor';
      s.position.y = 0;
      const lid = ctx.room.lids[this.targetLid];
      if (lid) {
        const ox = lid.center.x + 1.9;
        const oz = lid.center.z + 0.6;
        s.position.x = clamp(ox, -ROOM.floorRadius + 1, ROOM.floorRadius - 1);
        s.position.z = clamp(oz, -ROOM.floorRadius + 1, ROOM.floorRadius - 1);
      }
      s.action = null;
      s.speed = 0;
    } else if (s.action === 'drop') {
      s.mode = 'water';
      const lid = ctx.room.lids[this.targetLid];
      if (lid) {
        s.position.x = lid.center.x;
        s.position.z = lid.center.z;
      }
      s.position.y = -1.6;
      s.action = null;
      s.speed = 0;
    }
    s.actionTimer = 0;
  }

  private startClimb(): void {
    const s = this.player.state;
    s.mode = 'climb';
    s.action = 'climb';
    s.actionTimer = 0;
    s.actionTotal = PLAYER.climbTime;
    s.speed = 0;
  }

  private startDrop(): void {
    const s = this.player.state;
    s.mode = 'drop';
    s.action = 'drop';
    s.actionTimer = 0;
    s.actionTotal = PLAYER.dropTime;
    s.speed = 0;
  }

  private startEat(table: number): void {
    const s = this.player.state;
    this.targetTable = table;
    s.mode = 'floor';
    s.action = 'eat';
    s.actionTimer = 0;
    s.actionTotal = PLAYER.eatTime * ROLES[s.role].eat;
    s.speed = 0;
    this.task = 'eat';
  }

  // ------------------------------------------------------------------ 地板 AI
  private updateFloor(dt: number, ctx: BotContext): void {
    const s = this.player.state;
    const boss = ctx.boss;
    const bossDist = dist2D(s.position.x, s.position.z, boss.position.x, boss.position.z);

    // 1) 撤离优先级最高
    if (ctx.gateOpen) {
      this.task = 'extract';
      const d = dist2D(s.position.x, s.position.z, ctx.room.extractCenter.x, ctx.room.extractCenter.z);
      if (d < ROOM.extractRadius * 0.8) {
        this.extractHold += dt;
        s.speed = 0;
        if (this.extractHold > ROUND.extractHold * 0.5) {
          ctx.extract(this.player);
        }
      } else {
        this.moveToward(ctx.room.extractCenter.x, ctx.room.extractCenter.z, PLAYER.sprintSpeed * 0.82, dt, ctx);
      }
      if (bossDist < 3) this.flee(dt, ctx);
      return;
    }

    // 2) 拖拽救援
    if (s.draggingId !== null) {
      this.updateDrag(dt, ctx);
      return;
    }
    if (this.task === 'heal') {
      this.updateHeal(dt, ctx);
      return;
    }
    this.tryRescue(dt, ctx);

    // 3) 进食
    if (s.stamina < 42) {
      const table = this.nearestFoodTable(ctx);
      if (table >= 0) {
        const t = ctx.room.tables[table];
        const d = dist2D(s.position.x, s.position.z, t.center.x, t.center.z);
        if (d < 2.0) {
          this.startEat(table);
          return;
        }
        this.moveToward(t.center.x, t.center.z, PLAYER.runSpeed, dt, ctx);
        return;
      }
    }

    // 4) 绞盘（中后期且相对安全）
    if (ctx.phase >= 1 && bossDist > 7) {
      const winch = this.nearestInactiveWinch(ctx);
      if (winch >= 0) {
        this.task = 'winch';
        const w = ctx.room.winches[winch];
        const d = dist2D(s.position.x, s.position.z, w.center.x, w.center.z);
        if (d < 2.0) {
          s.speed = 0;
          this.channel += dt;
          if (this.channel >= 1) {
            this.channel = 0;
            const done = ctx.addWinch(winch, 1, this.player);
            if (done) ctx.credit(this.player, 'winch', 20);
          }
          return;
        }
        this.moveToward(w.center.x, w.center.z, PLAYER.runSpeed, dt, ctx);
        return;
      }
    }

    // 5) 逃命 / 巡游
    if (bossDist < 5.2) {
      this.flee(dt, ctx);
      return;
    }

    // 需要潜水（例如氧气不需要，但可去水下换线）——保持地板
    if (this.decisionTimer <= 0) {
      this.decisionTimer = 2 + Math.random() * 2;
      this.pickRoamTarget(ctx);
    }
    this.decisionTimer -= dt;
    this.moveToward(this.roamTarget.x, this.roamTarget.z, PLAYER.runSpeed * 0.72, dt, ctx);
    this.checkAccidentalHole(ctx);
  }

  private updateWater(dt: number, ctx: BotContext): void {
    const s = this.player.state;
    const boss = ctx.boss;
    const bossDist = dist2D(s.position.x, s.position.z, boss.position.x, boss.position.z);

    // 撤离阶段：找开盖洞上岸
    if (ctx.gateOpen) {
      const lid = ctx.room.nearestOpenLid(s.position.x, s.position.z);
      if (lid) {
        this.targetLid = lid.index;
        const d = dist2D(s.position.x, s.position.z, lid.center.x, lid.center.z);
        if (d < 1.5 && s.position.y > -1.4) {
          this.startClimb();
          return;
        }
        this.moveTo3D(lid.center.x, -0.7, lid.center.z, PLAYER.swimSpeed, dt, ctx);
        return;
      }
      // 没有开盖洞，去开关
      this.goSwitch(dt, ctx);
      return;
    }

    // 氧气不足：换气
    if (s.oxygen < 68) {
      const lid = ctx.room.nearestOpenLid(s.position.x, s.position.z);
      if (!lid) {
        this.goSwitch(dt, ctx);
        return;
      }
      this.targetLid = lid.index;
      const d = dist2D(s.position.x, s.position.z, lid.center.x, lid.center.z);
      if (d < ROOM.holeRadius - 0.25 && s.position.y > -1.1) {
        this.task = 'surface';
        s.speed = 0;
        s.yaw = Math.atan2(lid.center.x - s.position.x, lid.center.z - s.position.z);
        // 上浮贴水面换气（受开盖洞口天花板约束）
        s.position.y = Math.min(-0.5, s.position.y + dt * 1.2);
        s.position.y = Math.min(s.position.y, ctx.room.waterCeilingY(s.position.x, s.position.z));
        return;
      }
      this.moveTo3D(lid.center.x, -0.8, lid.center.z, PLAYER.swimSpeed, dt, ctx);
      return;
    }

    // 体力低：上岸找食物
    if (s.stamina < 30) {
      const lid = ctx.room.nearestOpenLid(s.position.x, s.position.z);
      if (lid) {
        this.targetLid = lid.index;
        const d = dist2D(s.position.x, s.position.z, lid.center.x, lid.center.z);
        if (d < 1.5 && s.position.y > -1.4) {
          this.startClimb();
          return;
        }
        this.moveTo3D(lid.center.x, -0.6, lid.center.z, PLAYER.swimSpeed, dt, ctx);
        return;
      }
    }

    // 水面换气太危险：远离洞口，巡游深处
    this.task = 'idle';
    if (this.decisionTimer <= 0) {
      this.decisionTimer = 3 + Math.random() * 3;
      this.pickWaterRoam(ctx);
    }
    this.decisionTimer -= dt;
    const depth = bossDist < 6 ? -4.8 : -3.4;
    this.moveTo3D(this.roamTarget.x, depth + Math.sin(this.taskTimer + s.id) * 0.8, this.roamTarget.z, PLAYER.swimSpeed * 0.8, dt, ctx);
    this.taskTimer += dt;

    // 敌方鱼钩预警：如果在水下洞口正下方，离开
    if (boss.currentStateLabel === '甩钩蓄力') {
      for (const lid of ctx.room.lids) {
        if (!lid.open) continue;
        if (dist2D(s.position.x, s.position.z, lid.center.x, lid.center.z) < ROOM.holeRadius + 1) {
          const away = Math.atan2(s.position.x - lid.center.x, s.position.z - lid.center.z);
          this.moveTo3D(
            s.position.x + Math.sin(away) * 5,
            s.position.y,
            s.position.z + Math.cos(away) * 5,
            PLAYER.swimSpeed * 1.2,
            dt,
            ctx
          );
          break;
        }
      }
    }
  }

  private goSwitch(dt: number, ctx: BotContext): void {
    const s = this.player.state;
    // 找最近的关闭洞口开关
    let lidIndex = -1;
    let best = Infinity;
    for (const lid of ctx.room.lids) {
      if (lid.open) continue;
      const sp = ctx.room.switchPosition(lid.index);
      const d = Math.hypot(sp.x - s.position.x, sp.y - s.position.y, sp.z - s.position.z);
      if (d < best) {
        best = d;
        lidIndex = lid.index;
      }
    }
    if (lidIndex < 0) return;
    this.task = 'switch';
    this.targetLid = lidIndex;
    const sp = ctx.room.switchPosition(lidIndex);
    if (best < 2.2) {
      s.speed = 0;
      this.channel += dt;
      if (this.channel >= 2 / ROLES[s.role].switch) {
        this.channel = 0;
        const lid = ctx.room.lids[lidIndex];
        if (lid && !lid.open) ctx.toggleLid(lidIndex, this.player);
        this.task = 'idle';
      }
    } else {
      this.moveTo3D(sp.x, sp.y, sp.z, PLAYER.swimSpeed, dt, ctx);
    }
  }

  // ------------------------------------------------------------------ 救援 / 救治
  private tryRescue(dt: number, ctx: BotContext): void {
    const s = this.player.state;
    if (this.task === 'drag') return;
    if (s.stamina < 25) return;

    for (const other of ctx.players) {
      if (!other.alive || other === this.player) continue;
      if (other.state.mode !== 'stunned') continue;
      if (other.state.beingDragged) continue;
      const d = dist2D(s.position.x, s.position.z, other.state.position.x, other.state.position.z);
      if (d > 9) continue;
      const bossDist = dist2D(ctx.boss.position.x, ctx.boss.position.z, other.state.position.x, other.state.position.z);
      if (s.role === 'doctor') {
        // 医生优先在安全距离边缘抢救治，避免队友 8 秒后死亡
        if (bossDist < 3.2) continue;
        this.task = 'rescue';
        if (d < 2.0) {
          this.task = 'heal';
          this.healTargetId = other.state.id;
          this.healTimer = 0;
          s.speed = 0;
        } else {
          this.moveToward(other.state.position.x, other.state.position.z, PLAYER.runSpeed, dt, ctx);
        }
        return;
      }
      if (bossDist < 7.5) continue;
      this.task = 'rescue';
      if (d < 1.9) {
        s.draggingId = other.state.id;
        other.state.beingDragged = true;
        this.task = 'drag';
        this.dragTimer = 0;
      } else {
        this.moveToward(other.state.position.x, other.state.position.z, PLAYER.runSpeed, dt, ctx);
      }
      return;
    }
  }

  private updateHeal(dt: number, ctx: BotContext): void {
    const s = this.player.state;
    const victim = ctx.players.find((p) => p.state.id === this.healTargetId);
    if (!victim || !victim.alive || victim.state.mode !== 'stunned' || victim.state.beingDragged) {
      this.task = 'idle';
      this.healTargetId = -1;
      this.healTimer = 0;
      return;
    }
    const d = dist2D(s.position.x, s.position.z, victim.state.position.x, victim.state.position.z);
    if (d > 2.4) {
      this.task = 'rescue';
      this.healTimer = 0;
      return;
    }
    s.speed = 0;
    s.yaw = Math.atan2(victim.state.position.x - s.position.x, victim.state.position.z - s.position.z);
    this.healTimer += dt;
    if (this.healTimer >= PLAYER.healTime) {
      ctx.heal(this.player, victim);
      this.task = 'idle';
      this.healTargetId = -1;
      this.healTimer = 0;
    }
  }

  private updateDrag(dt: number, ctx: BotContext): void {
    const s = this.player.state;
    const victim = ctx.players.find((p) => p.state.id === s.draggingId);
    if (!victim || !victim.alive || victim.state.mode !== 'stunned') {
      if (victim) victim.state.beingDragged = false;
      s.draggingId = null;
      this.task = 'idle';
      return;
    }
    s.stamina = clamp(s.stamina - PLAYER.dragStamina * dt, 0, PLAYER.maxStamina);
    this.dragTimer += dt;

    // 远离 Boss 的方向
    const boss = ctx.boss;
    let dx = victim.state.position.x - boss.position.x;
    let dz = victim.state.position.z - boss.position.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    s.yaw = Math.atan2(dx, dz);
    s.position.x += dx * PLAYER.dragSpeed * dt;
    s.position.z += dz * PLAYER.dragSpeed * dt;
    s.position.y = 0;
    ctx.room.resolveObstacles(s.position, PLAYER.bodyRadius);
    s.speed = PLAYER.dragSpeed;

    victim.state.position.x = s.position.x - dx * 0.9;
    victim.state.position.z = s.position.z - dz * 0.9;
    victim.state.position.y = 0;

    if (this.dragTimer > 3.2 || s.stamina <= 0) {
      victim.state.beingDragged = false;
      s.draggingId = null;
      if (victim.state.mode === 'stunned') {
        ctx.credit(this.player, 'rescues', 25);
        victim.state.score.rescued += 1;
      }
      this.task = 'idle';
      this.dragTimer = 0;
    }
  }

  // ------------------------------------------------------------------ 逃命
  private flee(dt: number, ctx: BotContext): void {
    const s = this.player.state;
    const boss = ctx.boss;
    const dx = s.position.x - boss.position.x;
    const dz = s.position.z - boss.position.z;
    const len = Math.hypot(dx, dz) || 1;
    let tx = s.position.x + (dx / len) * 6;
    let tz = s.position.z + (dz / len) * 6;
    // 沿圆周绕背
    const angle = Math.atan2(tz, tx) + 0.5 * Math.sign(Math.sin(ctx.elapsed * 0.3 + s.id));
    const r = Math.min(ROOM.floorRadius - 1.2, Math.hypot(tx, tz));
    tx = Math.cos(angle) * r;
    tz = Math.sin(angle) * r;
    this.moveToward(tx, tz, PLAYER.sprintSpeed, dt, ctx);
    this.checkAccidentalHole(ctx);
  }

  private checkAccidentalHole(ctx: BotContext): void {
    const s = this.player.state;
    for (const lid of ctx.room.lids) {
      if (!lid.open) continue;
      if (dist2D(s.position.x, s.position.z, lid.center.x, lid.center.z) < ROOM.holeRadius - 0.3) {
        this.targetLid = lid.index;
        this.startDrop();
        return;
      }
    }
  }

  // ------------------------------------------------------------------ 移动
  private moveToward(x: number, z: number, speed: number, dt: number, ctx: BotContext): void {
    const s = this.player.state;
    const dx = x - s.position.x;
    const dz = z - s.position.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 0.35) {
      s.speed = 0;
      return;
    }
    const effective = speed * staminaSpeedFactor(s.stamina);
    const step = Math.min(d, effective * dt);
    s.yaw = Math.atan2(dx, dz);
    s.position.x += (dx / d) * step;
    s.position.z += (dz / d) * step;
    s.position.y = 0;
    ctx.room.resolveObstacles(s.position, PLAYER.bodyRadius);
    s.speed = effective;
  }

  private moveTo3D(x: number, y: number, z: number, speed: number, dt: number, ctx: BotContext): void {
    const s = this.player.state;
    const dx = x - s.position.x;
    const dy = y - s.position.y;
    const dz = z - s.position.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 0.25) {
      s.speed = 0;
      return;
    }
    const roleMult = s.mode === 'water' ? ROLES[s.role].swim : 1;
    const effective = speed * roleMult * staminaSpeedFactor(s.stamina);
    const step = Math.min(d, effective * dt);
    s.yaw = Math.atan2(dx, dz);
    s.position.x += (dx / d) * step;
    s.position.y += (dy / d) * step;
    s.position.z += (dz / d) * step;
    s.position.y = clamp(
      s.position.y,
      ROOM.bottomY + 0.9,
      ctx.room.waterCeilingY(s.position.x, s.position.z)
    );
    const r = Math.hypot(s.position.x, s.position.z);
    if (r > ROOM.radius - 1.2) {
      s.position.x = (s.position.x / r) * (ROOM.radius - 1.2);
      s.position.z = (s.position.z / r) * (ROOM.radius - 1.2);
    }
    ctx.room.resolveObstacles(s.position, PLAYER.bodyRadius);
    s.speed = effective;
  }

  private nearestFoodTable(ctx: BotContext): number {
    const s = this.player.state;
    let best = -1;
    let bestDist = 14;
    for (const t of ctx.room.tables) {
      if (t.destroyed || t.food <= 0) continue;
      const d = dist2D(s.position.x, s.position.z, t.center.x, t.center.z);
      if (d < bestDist) {
        bestDist = d;
        best = t.index;
      }
    }
    return best;
  }

  private nearestInactiveWinch(ctx: BotContext): number {
    const s = this.player.state;
    let best = -1;
    let bestDist = 9;
    for (const w of ctx.room.winches) {
      if (w.active) continue;
      const d = dist2D(s.position.x, s.position.z, w.center.x, w.center.z);
      if (d < bestDist) {
        bestDist = d;
        best = w.index;
      }
    }
    return best;
  }

  private pickRoamTarget(_ctx: BotContext): void {
    const angle = Math.random() * Math.PI * 2;
    const r = 3 + Math.random() * 6.5;
    this.roamTarget.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
  }

  private pickWaterRoam(_ctx: BotContext): void {
    const angle = Math.random() * Math.PI * 2;
    const r = 3 + Math.random() * 7;
    // 尽量避开开盖洞正下方
    this.roamTarget.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
  }
}
