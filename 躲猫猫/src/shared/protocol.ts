/** 局域网客户端与服务端共享协议 */

export type SkillType = 'tighten' | 'relax' | 'wind' | 'cut';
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
  cats?: CatSnapshot[];
  props?: PushPropSnapshot[];
  mopDown: boolean;
}

export interface SnapshotMessage {
  type: 'snapshot';
  tick: number;
  phase: MatchPhase;
  timeLeft: number;
  hostId: number;
  players: PlayerSnapshot[];
  cat: CatSnapshot;
  cats?: CatSnapshot[];
  props?: PushPropSnapshot[];
  yarns: YarnSnapshot[];
  mopDown: boolean;
}

export interface EventMessage {
  type: 'event';
  text: string;
  kind: 'info' | 'warning' | 'success';
}

export interface EndMessage {
  type: 'end';
  ranking: PlayerRanking[];
  reason: 'time' | 'last' | 'cats';
}

export interface ErrorMessage {
  type: 'error';
  message: string;
}

/** 当前最优先的可缠绕目标提示 */
export interface WindHint {
  kind: 'player' | 'yarn' | 'anchor';
  id: number;
  len?: number;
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
  /** 毛线队列最后一条（最外层）的长度 */
  lastStrand: number;
  diameter: number;
  exposed: boolean;
  held: boolean;
  eliminated: boolean;
  ack: number;
  stun: number;
  cooldowns: Record<SkillType, number>;
  casting: { type: SkillType; progress: number } | null;
  /** 当前缠绕的玩家 ID */
  entangledWith: number | null;
  /** 当前连接的挂点 ID 与剩余绳长 */
  anchorId: number | null;
  anchorRope: number;
  windHint: WindHint | null;
  /** 本帧滚动动静比例（0~1）与动静半径（米） */
  noiseRatio?: number;
  noiseRadius?: number;
}

export type CatState =
  | 'PATROL'
  | 'CHASE'
  | 'POUNCE'
  | 'PLAY'
  | 'RETREAT'
  | 'INVESTIGATE'
  | 'STUNNED'
  | 'DODGE'
  | 'GO_SLEEP'
  | 'SLEEP';

export interface CatSnapshot {
  id?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: CatState;
  targetId?: number;
  /** 腾空阶段（跳跃），用于联机播放跳跃姿态与音效 */
  airborne?: boolean;
  /** 眩晕剩余时间 */
  stunLeft?: number;
  /** 疲劳比例 0~1 */
  fatigue?: number;
}

/** 高处可推动小物件的同步快照 */
export interface PushPropSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  /** 旋转四元数（服务端物理同步，可选以兼容旧快照） */
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
  armed: boolean;
}

export interface YarnSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  len: number;
  active: boolean;
}

export interface PlayerRanking {
  id: number;
  name: string;
  diameter: number;
  eliminated: boolean;
}

export type ClientMessage = JoinMessage | StartMessage | InputMessage;
export type ServerMessage = WelcomeMessage | SnapshotMessage | EventMessage | EndMessage | ErrorMessage;
