/** 局域网客户端与服务端共享协议 */

export type SkillType = 'tighten' | 'wind' | 'cut';
export type MatchPhase = 'lobby' | 'running' | 'ended';

export interface JoinMessage {
  type: 'join';
  roomCode: string;
  playerName: string;
}

export interface StartMessage {
  type: 'start';
}

export interface InputMessage {
  type: 'input';
  seq: number;
  moveX: number;
  moveY: number;
  yaw: number;
  skills: Record<SkillType, boolean>;
  /** 甩线：原地布绊线（「断开」未受困时的诱饵也走 skills.cut） */
  trap?: boolean;
}

export interface WelcomeMessage {
  type: 'welcome';
  playerId: number;
  hostId: number;
  roomCode: string;
  phase: MatchPhase;
  tick: number;
  timeLeft: number;
  players: PlayerSnapshot[];
  yarns: YarnSnapshot[];
  cat: CatSnapshot;
  mopDown: boolean;
  traps: TeaseSnapshot[];
  decoys: TeaseSnapshot[];
}

export interface SnapshotMessage {
  type: 'snapshot';
  tick: number;
  phase: MatchPhase;
  timeLeft: number;
  hostId: number;
  players: PlayerSnapshot[];
  cat: CatSnapshot;
  yarns: YarnSnapshot[];
  mopDown: boolean;
  traps: TeaseSnapshot[];
  decoys: TeaseSnapshot[];
}

export interface EventMessage {
  type: 'event';
  text: string;
  kind: 'info' | 'warning' | 'success';
}

export interface EndMessage {
  type: 'end';
  ranking: PlayerRanking[];
  reason: 'time' | 'last';
}

export interface ErrorMessage {
  type: 'error';
  message: string;
}

export interface PlayerSnapshot {
  id: number;
  name: string;
  color: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yarn: number;
  strandCount: number;
  diameter: number;
  exposed: boolean;
  held: boolean;
  eliminated: boolean;
  ack: number;
  stun: number;
  cooldowns: Record<SkillType, number>;
  teaseCd: number;
  casting: { type: SkillType; progress: number } | null;
}

export interface CatSnapshot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: 'PATROL' | 'CHASE' | 'POUNCE' | 'PLAY';
  targetId?: number;
}

export interface YarnSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  len: number;
  active: boolean;
}

/** 玩家甩出的线团 / 布下的绊线（同步给所有客户端显示） */
export interface TeaseSnapshot {
  id: number;
  x: number;
  z: number;
}

export interface PlayerRanking {
  id: number;
  name: string;
  diameter: number;
  eliminated: boolean;
}

export type ClientMessage = JoinMessage | StartMessage | InputMessage;
export type ServerMessage = WelcomeMessage | SnapshotMessage | EventMessage | EndMessage | ErrorMessage;
