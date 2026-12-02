/** 客户端 WebSocket：连接、输入上行和权威快照下行 */

import type {
  ClientMessage,
  EndMessage,
  EventMessage,
  InputMessage,
  PlayerRanking,
  ServerMessage,
  SkillType,
  SnapshotMessage,
  WelcomeMessage,
} from '../shared/protocol';

export interface NetworkCallbacks {
  onWelcome?: (msg: WelcomeMessage) => void;
  onSnapshot?: (msg: SnapshotMessage) => void;
  onEvent?: (text: string, kind: EventMessage['kind']) => void;
  onEnd?: (ranking: PlayerRanking[], reason: EndMessage['reason']) => void;
  onError?: (error: string) => void;
  onDisconnect?: () => void;
}

export class NetworkClient {
  callbacks: NetworkCallbacks = {};
  welcome: WelcomeMessage | null = null;
  latestSnapshot: SnapshotMessage | null = null;

  private ws: WebSocket | null = null;
  private seq = 0;
  private connected = false;
  private closing = false;

  async connect(serverUrl: string, roomCode: string, playerName: string): Promise<void> {
    this.disconnect();
    this.seq = 0;
    this.welcome = null;
    this.latestSnapshot = null;
    this.closing = false;

    return new Promise((resolve, reject) => {
      const wsUrl = serverUrl.replace(/^http/, 'ws');
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        ws.close();
        reject(new Error('连接服务器超时'));
      }, 6000);

      const fail = (message: string) => {
        this.callbacks.onError?.(message);
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error(message));
        }
      };

      ws.onopen = () => {
        this.send({ type: 'join', roomCode, playerName });
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as ServerMessage;
          switch (msg.type) {
            case 'welcome':
              this.welcome = msg;
              this.connected = true;
              this.callbacks.onWelcome?.(msg);
              if (!settled) {
                settled = true;
                window.clearTimeout(timeout);
                resolve();
              }
              break;
            case 'snapshot':
              this.latestSnapshot = msg;
              this.callbacks.onSnapshot?.(msg);
              break;
            case 'event':
              this.callbacks.onEvent?.(msg.text, msg.kind);
              break;
            case 'end':
              this.callbacks.onEnd?.(msg.ranking, msg.reason);
              break;
            case 'error':
              fail(msg.message || '未知错误');
              break;
          }
        } catch (err) {
          console.error('[网络] 消息解析失败:', err);
        }
      };

      ws.onerror = () => fail('无法连接到游戏服务器');
      ws.onclose = () => {
        window.clearTimeout(timeout);
        this.connected = false;
        if (!settled) {
          settled = true;
          reject(new Error('连接已断开'));
        }
        if (!this.closing) this.callbacks.onDisconnect?.();
      };
    });
  }

  /** 返回本次输入序号，供客户端预测和解使用 */
  sendInput(
    moveX: number,
    moveY: number,
    yaw: number,
    skills: Record<SkillType, boolean>,
    trap = false,
  ): number {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return 0;
    const msg: InputMessage = {
      type: 'input',
      seq: ++this.seq,
      moveX,
      moveY,
      yaw,
      skills: { ...skills },
      trap,
    };
    this.ws.send(JSON.stringify(msg));
    return msg.seq;
  }

  startMatch() {
    this.send({ type: 'start' });
  }

  disconnect() {
    this.closing = true;
    if (this.ws) this.ws.close();
    this.ws = null;
    this.connected = false;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  get playerId(): number {
    return this.welcome?.playerId ?? 0;
  }

  private send(msg: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
