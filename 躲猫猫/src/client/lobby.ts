/** 联机大厅：动态局域网地址、房码/扫码加入、统一等待与开局 */

import QRCode from 'qrcode';
import { NetworkClient } from './network';
import type { SnapshotMessage } from '../shared/protocol';
import { catVoice, VOICE_PACKS, type CatVoicePack } from '../audio/catVoice';

function gameServerUrl(): string {
  // 页面可能由 Vite（5173）或游戏服务器（8787）托管，API 与 WebSocket 始终指向 8787 端口
  return `${location.protocol}//${location.hostname}:8787`;
}

export class LobbyUI {
  private readonly container: HTMLElement;
  private onStartGame?: (isMultiplayer: boolean) => void;
  private playerId = 0;
  private roomCode = '';
  private joinUrl = '';
  private lanIp = '';
  private started = false;
  private bound = false;

  constructor(private readonly networkClient: NetworkClient) {
    this.container = this.createUI();
    document.body.appendChild(this.container);
  }

  private createUI(): HTMLElement {
    const overlay = document.createElement('div');
    overlay.id = 'lobby-overlay';
    overlay.innerHTML = `
      <div class="lobby-panel">
        <h1>躲猫猫 · 毛线球</h1>
        <p class="subtitle">同一 WiFi · 2~6 人联机</p>
        <div id="lobby-menu">
          <button id="btn-solo" class="btn-primary">单人模式</button>
          <button id="btn-host" class="btn-secondary">开房联机</button>
          <button id="btn-join" class="btn-secondary">加入房间</button>
          <div class="voice-picker" title="真实录音来自 SoundDino / BigSoundBank（免费音效）">
            <span>猫叫声</span>
            <select id="voice-pack"></select>
            <button id="voice-preview" class="voice-preview" type="button">试听</button>
          </div>
        </div>
        <div id="lobby-host" class="hidden">
          <h2>创建房间</h2>
          <input type="text" id="host-name" placeholder="你的名字" maxlength="12" value="玩家1">
          <button id="btn-create" class="btn-primary">创建</button>
          <button class="btn-back">返回</button>
        </div>
        <div id="lobby-join" class="hidden">
          <h2>加入房间</h2>
          <input type="text" id="join-name" placeholder="你的名字" maxlength="12" value="玩家2">
          <input type="text" id="join-code" placeholder="6 位房间码" maxlength="6" style="text-transform: uppercase;">
          <button id="btn-connect" class="btn-primary">加入</button>
          <button class="btn-back">返回</button>
        </div>
        <div id="lobby-room" class="hidden">
          <h2>等待玩家加入</h2>
          <div class="room-code" id="display-code">------</div>
          <p class="hint">朋友打开二维码页面，输入名字即可加入</p>
          <div id="qrcode-container"></div>
          <div class="url-text" id="join-url"></div>
          <div class="players-list" id="players-list"></div>
          <p class="hint" id="room-notice"></p>
          <button id="btn-start" class="btn-primary">开始游戏</button>
        </div>
        <div id="lobby-status" class="hidden">
          <div class="spinner"></div>
          <p id="status-text">连接中...</p>
        </div>
      </div>`;
    return overlay;
  }

  show() {
    this.container.style.display = 'flex';
    if (!this.bound) {
      this.bindEvents();
      this.bound = true;
    }
    const code = new URLSearchParams(location.search).get('room')?.toUpperCase();
    if (code?.length === 6) {
      (this.container.querySelector('#join-code') as HTMLInputElement).value = code;
      this.showPanel('lobby-join');
    }
  }

  hide() {
    this.container.style.display = 'none';
  }

  private bindEvents() {
    const select = this.container.querySelector('#voice-pack') as HTMLSelectElement | null;
    if (select) {
      for (const pack of VOICE_PACKS) {
        const option = document.createElement('option');
        option.value = pack.id;
        option.textContent = pack.name;
        option.title = pack.desc;
        select.appendChild(option);
      }
      select.value = catVoice.getPack();
      select.addEventListener('change', () => {
        catVoice.setPack(select.value as CatVoicePack);
        void catVoice.preview();
      });
    }
    this.container.querySelector('#voice-preview')?.addEventListener('click', () => void catVoice.preview());

    this.container.querySelector('#btn-solo')?.addEventListener('click', () => {
      this.hide();
      this.onStartGame?.(false);
    });
    this.container.querySelector('#btn-host')?.addEventListener('click', () => this.showPanel('lobby-host'));
    this.container.querySelector('#btn-join')?.addEventListener('click', () => this.showPanel('lobby-join'));
    this.container.querySelectorAll('.btn-back').forEach((btn) => {
      btn.addEventListener('click', () => this.showPanel('lobby-menu'));
    });
    this.container.querySelector('#btn-create')?.addEventListener('click', () => void this.createRoom());
    this.container.querySelector('#btn-connect')?.addEventListener('click', () => void this.joinRoom());
    this.container.querySelector('#btn-start')?.addEventListener('click', () => this.networkClient.startMatch());
  }

  private bindRoomNetwork() {
    this.networkClient.callbacks.onWelcome = (msg) => {
      this.playerId = msg.playerId;
      this.roomCode = msg.roomCode;
      this.joinUrl = this.makeJoinUrl(msg.roomCode);
      if (this.networkClient.latestSnapshot) this.updateRoom(this.networkClient.latestSnapshot);
    };
    this.networkClient.callbacks.onSnapshot = (msg) => {
      this.updateRoom(msg);
      if (msg.phase === 'running' && !this.started) {
        this.started = true;
        this.hide();
        this.onStartGame?.(true);
      }
    };
    this.networkClient.callbacks.onEvent = (text) => {
      const notice = this.container.querySelector('#room-notice');
      if (notice) notice.textContent = text;
    };
    this.networkClient.callbacks.onDisconnect = () => {
      if (this.started) return;
      alert('与服务器断开连接');
      this.showPanel('lobby-menu');
    };
  }

  private async createRoom() {
    const nameInput = this.container.querySelector('#host-name') as HTMLInputElement;
    const name = nameInput.value.trim() || '玩家1';
    this.showPanel('lobby-status');
    this.setStatus('创建房间中...');
    this.bindRoomNetwork();

    try {
      const server = gameServerUrl();
      const response = await fetch(`${server}/api/room/create`, { method: 'POST' });
      if (!response.ok) throw new Error('创建失败');
      const data = await response.json() as { code: string; lanIp: string };
      this.roomCode = data.code;
      this.lanIp = data.lanIp;
      this.joinUrl = this.makeJoinUrl(data.code);
      this.setStatus('连接服务器...');
      await this.networkClient.connect(server, data.code, name);
      this.displayRoom();
    } catch (err) {
      alert(`创建房间失败：${err instanceof Error ? err.message : '未知错误'}`);
      this.showPanel('lobby-menu');
    }
  }

  private async joinRoom() {
    const nameInput = this.container.querySelector('#join-name') as HTMLInputElement;
    const codeInput = this.container.querySelector('#join-code') as HTMLInputElement;
    const name = nameInput.value.trim() || '玩家2';
    const code = codeInput.value.trim().toUpperCase();
    if (code.length !== 6) {
      alert('请输入 6 位房间码');
      return;
    }
    this.showPanel('lobby-status');
    this.setStatus('加入房间中...');
    this.bindRoomNetwork();

    try {
      await this.networkClient.connect(gameServerUrl(), code, name);
      this.displayRoom();
    } catch (err) {
      alert(`加入房间失败：${err instanceof Error ? err.message : '未知错误'}`);
      this.showPanel('lobby-menu');
    }
  }

  private makeJoinUrl(code: string): string {
    const url = new URL(location.origin);
    if (this.lanIp && ['localhost', '127.0.0.1', '::1'].includes(url.hostname)) url.hostname = this.lanIp;
    url.pathname = '/';
    url.search = `?room=${code}`;
    return url.toString();
  }

  private displayRoom() {
    this.showPanel('lobby-room');
    const codeEl = this.container.querySelector('#display-code');
    if (codeEl) codeEl.textContent = this.roomCode;
    const urlEl = this.container.querySelector('#join-url');
    if (urlEl) urlEl.textContent = this.joinUrl;
    if (this.networkClient.latestSnapshot) this.updateRoom(this.networkClient.latestSnapshot);

    const qrContainer = this.container.querySelector('#qrcode-container');
    if (qrContainer) {
      qrContainer.replaceChildren();
      void QRCode.toDataURL(this.joinUrl, {
        width: 180,
        margin: 1,
        color: { dark: '#17171eff', light: '#ffffffff' },
      }).then((url) => {
        const img = document.createElement('img');
        img.src = url;
        img.alt = '扫码加入房间';
        img.style.cssText = 'border-radius:8px;margin:12px 0;width:180px;height:180px';
        qrContainer.appendChild(img);
      }).catch(() => {
        qrContainer.textContent = '请使用房间码或下方链接加入';
      });
    }
  }

  private updateRoom(msg: SnapshotMessage) {
    if (this.started) return;
    const list = this.container.querySelector('#players-list');
    if (list) {
      list.replaceChildren();
      for (const p of msg.players) {
        const row = document.createElement('div');
        row.className = 'player-item';
        row.textContent = `${p.id === msg.hostId ? '房主 · ' : ''}${p.name}${p.id === this.playerId ? '（你）' : ''}`;
        list.appendChild(row);
      }
    }
    const start = this.container.querySelector('#btn-start') as HTMLButtonElement;
    const isHost = msg.hostId === this.playerId;
    start.classList.toggle('hidden', !isHost);
    start.disabled = msg.players.length < 2;
    start.textContent = msg.players.length < 2 ? `等待玩家（${msg.players.length}/2）` : `开始游戏（${msg.players.length}/6）`;
    const notice = this.container.querySelector('#room-notice');
    if (notice && !isHost) notice.textContent = '等待房主开始游戏';
  }

  private showPanel(panelId: string) {
    for (const id of ['lobby-menu', 'lobby-host', 'lobby-join', 'lobby-room', 'lobby-status']) {
      this.container.querySelector(`#${id}`)?.classList.toggle('hidden', id !== panelId);
    }
  }

  private setStatus(text: string) {
    const el = this.container.querySelector('#status-text');
    if (el) el.textContent = text;
  }

  onStart(callback: (isMultiplayer: boolean) => void) {
    this.onStartGame = callback;
  }
}
