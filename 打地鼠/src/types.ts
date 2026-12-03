import type { PhaseIndex } from './config';

export type PlayerMode = 'water' | 'floor' | 'climb' | 'drop' | 'stunned' | 'eliminated' | 'extracted';

export type EliminationReason = 'drown' | 'hook' | 'stun-hook' | null;

export interface ScoreRecord {
  survivalTime: number;
  rescues: number;
  blocks: number;
  lidShares: number;
  winch: number;
  rescued: number;
  extracted: boolean;
  extractOrder: number;
  total: number;
}

export interface PlayerState {
  id: number;
  name: string;
  isBot: boolean;
  color: number;
  position: { x: number; y: number; z: number };
  yaw: number;
  mode: PlayerMode;
  oxygen: number;
  stamina: number;
  /** 击晕剩余时间 */
  stunTimer: number;
  /** 攀爬/入水/进食进度 0-1 */
  actionTimer: number;
  actionTotal: number;
  /** 正在执行的动作类型 */
  action: 'climb' | 'drop' | 'eat' | 'channel' | null;
  /** 通道目标（开关/绞盘） */
  channelTarget: string | null;
  /** 是否被拖拽 */
  beingDragged: boolean;
  /** 是否正在拖拽别人 */
  draggingId: number | null;
  elimination: EliminationReason;
  survivalTime: number;
  score: ScoreRecord;
  /** 是否在半身露头换气状态 */
  atSurface: boolean;
  /** 移动速度（用于动画） */
  speed: number;
}

export interface HookState {
  active: boolean;
  /** 路径点（世界坐标）：发射点 → 洞口 → 目标 */
  points: { x: number; y: number; z: number }[];
  segment: number;
  t: number;
  speed: number;
  targetId: number;
  /** 是否已经回收中 */
  retracting: boolean;
  /** 当前钩头位置 */
  head: { x: number; y: number; z: number };
  /** 是否命中过 */
  hit: boolean;
}

export interface GameEvents {
  onToast?: (text: string, kind?: 'info' | 'danger' | 'success' | 'warn') => void;
  onPhase?: (phase: PhaseIndex) => void;
  onEliminated?: (player: PlayerState, reason: EliminationReason) => void;
  onExtracted?: (player: PlayerState) => void;
  onEnd?: () => void;
  onBossState?: (label: string) => void;
}

export interface LidRuntime {
  index: number;
  center: { x: number; z: number };
  open: boolean;
  /** 开启动画进度 0-1 */
  openProgress: number;
  /** 切换中剩余时间（秒） */
  switching: number;
  switchingTarget: boolean;
}

export interface TableRuntime {
  index: number;
  center: { x: number; z: number };
  food: number;
  durability: number;
  destroyed: boolean;
  recoverTimer: number;
  eatCooldown: number;
}

export interface WinchRuntime {
  index: number;
  center: { x: number; z: number };
  progress: number;
  active: boolean;
}

export type InteractKind =
  | 'switch'
  | 'climb'
  | 'drop'
  | 'eat'
  | 'drag'
  | 'winch'
  | 'extract'
  | null;

export interface InteractTarget {
  kind: InteractKind;
  id: number;
  label: string;
  hold: boolean;
  progress?: number;
}
