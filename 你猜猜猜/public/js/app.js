'use strict';

/* ======================= 常量 ======================= */
const ITEMS = {
  cola: { label: 'COLA', name: '经典可乐' },
  lemon: { label: 'LEMON', name: '柠檬苏打' },
  soda: { label: 'BERRY', name: '蓝莓汽水' },
  grape: { label: 'GRAPE', name: '葡萄气泡' },
  peach: { label: 'PEACH', name: '蜜桃气泡' },
  lime: { label: 'LIME', name: '青柠罐头' }
};
const ITEM_IDS = Object.keys(ITEMS);
const MAX_ROUNDS = 4;
const ROUND_SIZES = [3, 4, 5, 6];
const SESSION_KEY = 'guessstack:session';
const NAME_KEY = 'guessstack:name';
const STACK_PAD = 6;
const MAX_PLAYERS = 8;

/* ======================= DOM ======================= */
const $ = (id) => document.getElementById(id);

const entryScreen = $('entry-screen');
const lobbyScreen = $('lobby-screen');
const gameScreen = $('game-screen');
const victoryEl = $('victory');
const toastEl = $('toast');
const ghostHolder = $('ghost-holder');

const nameInput = $('name-input');
const codeInput = $('code-input');
const createBtn = $('create-btn');
const joinBtn = $('join-btn');
const entryTip = $('entry-tip');

const lobbyCode = $('lobby-code');
const lobbyCount = $('lobby-count');
const joinLink = $('join-link');
const copyLink = $('copy-link');
const qrImg = $('qr-img');
const lobbyPlayers = $('lobby-players');
const startBtn = $('start-btn');
const waitingTip = $('waiting-tip');

const hudRound = $('hud-round');
const hudN = $('hud-n');
const hudAttempts = $('hud-attempts');
const hudTimer = $('hud-timer');
const hudCode = $('hud-code');

const trayItems = $('tray-items');
const trayCount = $('tray-count');
const stackEl = $('stack');
const stackCount = $('stack-count');
const crateEl = $('crate');
const crateInner = $('crate-inner');
const crateStatus = $('crate-status');
const crateTip = $('crate-tip');

const railList = $('rail-list');
const railEmpty = $('rail-empty');

const feedbackEl = $('feedback');
const feedbackIcon = $('feedback-icon');
const feedbackTitle = $('feedback-title');
const feedbackDesc = $('feedback-desc');
const attemptsTrack = $('attempts-track');
const resetBtn = $('reset-btn');
const confirmBtn = $('confirm-btn');

const victoryName = $('victory-name');
const victoryTime = $('victory-time');
const victorySub = $('victory-sub');
const victoryRank = $('victory-rank');
const replayBtn = $('replay-btn');
const leaveBtn = $('leave-btn');

/* ======================= 状态 ======================= */
const socket = io();

const S = {
  screen: 'entry',
  roomCode: null,
  youId: null,
  token: null,
  host: false,
  room: null,
  phase: 'entry',
  round: 0,
  n: 0,
  maxRounds: MAX_ROUNDS,
  itemSet: [],
  stack: [],
  trayOrder: [],
  history: [],
  attempts: 0,
  feedback: null,
  cleared: false,
  final: false,
  submitting: false,
  picked: null,
  serverOffset: 0,
  startedAt: 0,
  finishedAt: 0,
  myFinishMs: null,
  lanUrl: null,
  joinUrl: '',
  victoryDelayUntil: 0,
  victoryTimer: null,
  connected: false,
  railSignature: '',
  lobbySignature: '',
  busy: false
};

let ghostEl = null;
let gesture = null;
let syncTimer = null;
let toastTimer = null;
let started = false;

/* ======================= 工具 ======================= */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function shuffle(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatMs(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function usesCompactLayout() {
  return window.matchMedia('(max-width: 1060px)').matches;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, isError) {
  if (!message) return;
  toastEl.textContent = message;
  toastEl.classList.toggle('error', !!isError);
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

function setScreen(name) {
  S.screen = name;
  entryScreen.classList.toggle('hidden', name !== 'entry');
  lobbyScreen.classList.toggle('hidden', name !== 'lobby');
  gameScreen.classList.toggle('hidden', name !== 'game');
}

function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data && data.code && data.playerId && data.token) return data;
    return null;
  } catch (err) {
    return null;
  }
}

function writeSession(data) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(data));
  } catch (err) {
    /* ignore */
  }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch (err) {
    /* ignore */
  }
}

function emitAck(event, payload, callback) {
  let finished = false;
  const timer = setTimeout(() => {
    if (finished) return;
    finished = true;
    callback(null);
  }, 9000);
  socket.emit(event, payload, (res) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    callback(res);
  });
}

/* ======================= 汽水罐渲染 ======================= */
function createCan(id, extraClass) {
  const item = ITEMS[id] || ITEMS.cola;
  const el = document.createElement('div');
  el.className = `can item-${ITEMS[id] ? id : 'cola'}${extraClass ? ` ${extraClass}` : ''}`;
  el.dataset.item = ITEMS[id] ? id : 'cola';
  el.innerHTML = `<i class="rim"></i><span class="lbl">${item.label}</span>`;
  return el;
}

function buildHeroCans() {
  const host = $('hero-cans');
  if (!host) return;
  host.innerHTML = '';
  const picks = ['cola', 'lemon', 'soda', 'grape'];
  const layout = [
    { left: '2%', tilt: '-7deg', delay: '0s' },
    { left: '20%', tilt: '4deg', delay: '-1.4s' },
    { left: '38%', tilt: '-3deg', delay: '-2.6s' },
    { left: '55%', tilt: '6deg', delay: '-3.8s' }
  ];
  picks.forEach((id, index) => {
    const wrap = document.createElement('div');
    wrap.className = 'hero-can';
    wrap.style.left = layout[index].left;
    wrap.style.setProperty('--tilt', layout[index].tilt);
    wrap.style.animationDelay = layout[index].delay;
    wrap.appendChild(createCan(id));
    host.appendChild(wrap);
  });
}

/* ======================= 入口 / 大厅 ======================= */
function initEntry() {
  const savedName = (() => {
    try {
      return localStorage.getItem(NAME_KEY) || '';
    } catch (err) {
      return '';
    }
  })();
  if (savedName) nameInput.value = savedName;

  const match = location.pathname.match(/^\/join\/([A-Za-z0-9]{3,8})/);
  if (match) {
    codeInput.value = match[1].toUpperCase();
    entryTip.textContent = '已识别邀请房间码，输入昵称后点击「加入」即可。';
    setTimeout(() => nameInput.focus(), 200);
  }
}

function currentName() {
  const raw = nameInput.value.trim().slice(0, 10);
  const name = raw || '玩家';
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch (err) {
    /* ignore */
  }
  return name;
}

function setBusy(busy) {
  S.busy = busy;
  createBtn.disabled = busy;
  joinBtn.disabled = busy;
  createBtn.textContent = busy ? '连接中…' : '创建房间';
}

function createRoom() {
  if (S.busy) return;
  setBusy(true);
  emitAck('room:create', { name: currentName() }, (res) => {
    setBusy(false);
    if (!res || !res.ok) {
      showToast((res && res.error) || '创建房间失败，请确认服务已启动', true);
      return;
    }
    enterRoom(res);
  });
}

function joinRoom() {
  if (S.busy) return;
  const code = codeInput.value.trim().toUpperCase();
  if (code.length < 4) {
    showToast('请输入正确的房间码', true);
    codeInput.focus();
    return;
  }
  setBusy(true);
  emitAck('room:join', { code, name: currentName() }, (res) => {
    setBusy(false);
    if (!res || !res.ok) {
      showToast((res && res.error) || '加入房间失败', true);
      return;
    }
    enterRoom(res);
  });
}

function enterRoom(res) {
  S.roomCode = res.code;
  S.youId = res.playerId;
  S.token = res.token;
  S.host = !!res.host;
  S.phase = res.state ? res.state.phase : 'lobby';
  writeSession({ code: res.code, playerId: res.playerId, token: res.token });
  applyState(res.state);
  ensureLanUrl();
}

async function ensureLanUrl() {
  if (S.lanUrl) {
    updateInvite();
    return;
  }
  try {
    const response = await fetch('/api/server-info', { cache: 'no-store' });
    const data = await response.json();
    S.lanUrl = data.lanUrl || location.origin;
  } catch (err) {
    S.lanUrl = location.origin;
  }
  updateInvite();
}

function updateInvite() {
  if (!S.roomCode) return;
  const base = S.lanUrl || location.origin;
  S.joinUrl = `${base}/join/${S.roomCode}`;
  joinLink.textContent = S.joinUrl;
  qrImg.src = `/api/qr?text=${encodeURIComponent(S.joinUrl)}`;
  document.title = `房间 ${S.roomCode} · 你猜猜猜`;
}

function lobbySignatureOf(state) {
  return JSON.stringify({
    code: state.code,
    host: state.hostId,
    players: state.players.map((p) => [p.id, p.name, p.connected])
  });
}

function renderLobby() {
  const state = S.room;
  if (!state) return;
  lobbyCode.textContent = state.code;
  lobbyCount.textContent = String(state.players.length);
  const isHost = state.hostId === S.youId;
  startBtn.classList.toggle('hidden', !isHost);
  waitingTip.classList.toggle('hidden', isHost);
  startBtn.textContent = state.players.length <= 1 ? '开始单人试玩' : '开始游戏';

  const signature = lobbySignatureOf(state);
  if (signature === S.lobbySignature) return;
  S.lobbySignature = signature;

  const frag = document.createDocumentFragment();
  state.players.forEach((p) => {
    const chip = document.createElement('div');
    chip.className = 'player-chip';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    dot.style.color = p.color;
    const name = document.createElement('span');
    name.className = 'pname';
    name.textContent = p.name;
    chip.appendChild(dot);
    chip.appendChild(name);
    if (p.id === state.hostId) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = '房主';
      chip.appendChild(tag);
    }
    if (p.id === S.youId) {
      const tag = document.createElement('span');
      tag.className = 'tag you';
      tag.textContent = '你';
      chip.appendChild(tag);
    }
    if (!p.connected) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.style.color = '#ff9aa5';
      tag.style.background = 'rgba(255,107,122,.12)';
      tag.textContent = '离线';
      chip.appendChild(tag);
    }
    frag.appendChild(chip);
  });
  lobbyPlayers.innerHTML = '';
  lobbyPlayers.appendChild(frag);
}

function copyInvite() {
  const text = S.joinUrl || location.href;
  const done = () => showToast('邀请链接已复制');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, done) {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
    done();
  } catch (err) {
    showToast('复制失败，请手动选择链接', true);
  }
  document.body.removeChild(area);
}

/* ======================= 状态同步 ======================= */
function applyState(state) {
  if (!state) return;
  S.room = state;
  S.phase = state.phase;
  S.serverOffset = state.serverNow - Date.now();
  S.startedAt = state.startedAt || 0;
  S.finishedAt = state.finishedAt || 0;
  S.host = state.hostId === S.youId;
  S.maxRounds = state.maxRounds || MAX_ROUNDS;

  const me = state.players.find((p) => p.id === S.youId) || null;
  if (me) S.myFinishMs = me.finishMs;

  hudCode.textContent = state.code;
  S.lobbySignature = '';

  if (state.phase === 'lobby') {
    setScreen('lobby');
    renderLobby();
  } else if (state.phase === 'playing') {
    setScreen('game');
    renderHud();
    renderRail();
    updateTimer();
    renderControls();
  } else if (state.phase === 'finished') {
    setScreen('game');
    renderHud();
    renderRail();
    updateTimer();
    renderControls();
    handleVictory(state);
  }
}

function handleVictory(state) {
  const show = () => {
    renderVictory(state);
    victoryEl.classList.remove('hidden');
  };
  const delay = S.victoryDelayUntil - Date.now();
  if (delay > 0) {
    clearTimeout(S.victoryTimer);
    S.victoryTimer = setTimeout(show, delay);
  } else {
    show();
  }
}

function beginRound(data) {
  S.round = data.round;
  S.n = data.n;
  S.maxRounds = data.maxRounds || MAX_ROUNDS;
  S.itemSet = Array.isArray(data.itemSet) ? data.itemSet.slice() : [];
  const incoming = Array.isArray(data.stack) ? data.stack.slice() : [];
  S.stack = incoming.filter((id) => S.itemSet.includes(id));
  S.attempts = Number(data.attempts) || 0;
  S.trayOrder = shuffle(S.itemSet.filter((id) => !S.stack.includes(id)));
  S.history = [];
  for (let i = 0; i < S.attempts; i += 1) S.history.push(null);
  S.feedback =
    data.lastFeedback === null || data.lastFeedback === undefined
      ? null
      : { correct: data.lastFeedback, total: S.n };
  S.cleared = false;
  S.final = false;
  S.submitting = false;
  S.victoryDelayUntil = 0;
  clearTimeout(S.victoryTimer);
  S.victoryTimer = null;

  clearPicked();
  hideInsertLine();
  closeCrate();
  victoryEl.classList.add('hidden');

  setScreen('game');
  renderHud();
  renderBoard();
  renderAttempts();
  renderFeedback(false);
  renderControls();
  renderRail();
  updateTimer();

  if (usesCompactLayout()) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/* ======================= HUD / 棋盘 ======================= */
function renderHud() {
  hudRound.textContent = S.round ? `${S.round} / ${S.maxRounds}` : `- / ${S.maxRounds}`;
  hudN.textContent = S.n ? `${S.n} 罐` : '—';
  hudAttempts.textContent = String(S.attempts);
  hudCode.textContent = S.roomCode || '-----';
}

function getStep() {
  const value = parseFloat(getComputedStyle(stackEl).getPropertyValue('--stack-step'));
  return Number.isFinite(value) && value > 0 ? value : 56;
}

function renderBoard(freshId) {
  renderTray();
  renderStack(freshId);
  renderControls();
}

function trayRotation(index) {
  const pattern = [-3, 2, -1.5, 3.5, -2.5, 1.5];
  return pattern[index % pattern.length];
}

function renderTray() {
  trayItems.innerHTML = '';
  const canCount = S.trayOrder.length;
  trayCount.textContent = `${canCount} 罐`;

  if (!S.n) {
    const empty = document.createElement('div');
    empty.className = 'tray-empty';
    empty.textContent = '正在载入回合…';
    trayItems.appendChild(empty);
    return;
  }

  if (canCount === 0) {
    const empty = document.createElement('div');
    empty.className = 'tray-empty';
    empty.textContent = S.stack.length === S.n ? '全部汽水已放上立柱' : '汽水都被你拿起来啦';
    trayItems.appendChild(empty);
    return;
  }

  S.trayOrder.forEach((id, index) => {
    const wrap = document.createElement('div');
    wrap.className = 'tray-item';
    wrap.style.setProperty('--rot', `${trayRotation(index)}deg`);
    wrap.appendChild(createCan(id));
    trayItems.appendChild(wrap);
  });
}

function renderStack(freshId) {
  stackEl.innerHTML = '';
  if (!S.n) {
    stackEl.style.height = '80px';
    stackCount.textContent = '0 / 0';
    return;
  }
  const step = getStep();
  const height = S.n * step + 14;
  stackEl.style.height = `${height}px`;
  stackCount.textContent = `${S.stack.length} / ${S.n}`;

  for (let i = 0; i < S.n; i += 1) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.style.bottom = `${i * step + STACK_PAD}px`;
    const mark = document.createElement('em');
    mark.textContent = String(i + 1);
    slot.appendChild(mark);
    stackEl.appendChild(slot);
  }

  S.stack.forEach((id, index) => {
    const wrap = document.createElement('div');
    wrap.className = `stack-can${freshId === id ? ' fresh' : ''}`;
    wrap.style.bottom = `${index * step + STACK_PAD - 1}px`;
    wrap.appendChild(createCan(id));
    stackEl.appendChild(wrap);
  });
}

function renderControls() {
  const canConfirm =
    S.n > 0 &&
    S.stack.length === S.n &&
    !S.submitting &&
    !S.cleared &&
    S.phase === 'playing' &&
    !S.final;
  confirmBtn.disabled = !canConfirm;
  confirmBtn.textContent = S.submitting ? '判定中…' : '确认堆叠';
  resetBtn.disabled = S.cleared || S.submitting || S.stack.length === 0;
}

function renderAttempts() {
  attemptsTrack.innerHTML = '';
  if (!S.history.length) {
    const empty = document.createElement('span');
    empty.className = 'attempts-empty';
    empty.textContent = '暂无记录';
    attemptsTrack.appendChild(empty);
    return;
  }
  S.history.forEach((value, index) => {
    const chip = document.createElement('span');
    chip.className = 'attempt-chip';
    chip.textContent = value === null || value === undefined ? '·' : String(value);
    chip.title = value === null || value === undefined ? '次数记录' : `第 ${index + 1} 次：${value} 个位置正确`;
    if (value === null || value === undefined) {
      chip.classList.add('miss');
    } else if (value === S.n && S.n > 0) {
      chip.classList.add('perfect');
    } else if (value > 0) {
      chip.classList.add('partial');
    } else {
      chip.classList.add('miss');
    }
    attemptsTrack.appendChild(chip);
  });
  attemptsTrack.scrollLeft = attemptsTrack.scrollWidth;
}

function renderFeedback(bump) {
  feedbackEl.classList.remove('partial', 'perfect', 'miss');
  if (S.cleared) {
    feedbackEl.classList.add('perfect');
    feedbackIcon.textContent = '全';
    feedbackTitle.textContent = S.final ? '全部通关！' : '本回合通过！';
    feedbackDesc.textContent = S.final
      ? '你率先完成了全部 4 个回合'
      : '神秘箱已打开，即将进入下一回合…';
  } else if (S.feedback) {
    const { correct, total } = S.feedback;
    feedbackIcon.textContent = String(correct);
    feedbackTitle.textContent = `第 ${S.attempts} 次确认`;
    feedbackDesc.textContent = `${correct} / ${total} 个位置正确 · ${
      correct === 0 ? '一个都没对上，换个思路' : '不会告诉你具体是哪几个'
    }`;
    if (correct === 0) feedbackEl.classList.add('miss');
    else feedbackEl.classList.add('partial');
  } else {
    feedbackIcon.textContent = '?';
    feedbackTitle.textContent = '尚未提交';
    feedbackDesc.textContent = S.n
      ? `按你的猜测堆好 ${S.n} 罐汽水，然后确认`
      : '正在载入…';
  }

  if (bump) {
    feedbackEl.classList.remove('bump');
    void feedbackEl.offsetWidth;
    feedbackEl.classList.add('bump');
  }
}

/* ======================= 神秘箱 ======================= */
function closeCrate() {
  crateEl.classList.remove('open');
  crateInner.innerHTML = '';
  crateStatus.textContent = '已封存';
  crateTip.textContent = '全部猜中后自动开箱';
}

function openCrate(secret) {
  crateEl.classList.add('open');
  crateInner.innerHTML = '';
  secret.forEach((id, index) => {
    const wrap = document.createElement('div');
    wrap.className = 'crate-can';
    wrap.style.bottom = `${index * 31 + 6}px`;
    wrap.style.animationDelay = `${index * 60}ms`;
    wrap.appendChild(createCan(id));
    crateInner.appendChild(wrap);
  });
  crateStatus.textContent = '已开启';
  crateTip.textContent = S.final ? '顺序揭晓 · 你已完成全部回合' : '顺序揭晓 · 准备下一回合';
}

/* ======================= 其他玩家小窗 ======================= */
function railSignatureOf(state) {
  return JSON.stringify(
    state.players
      .filter((p) => p.id !== S.youId)
      .map((p) => [p.id, p.connected, p.round, p.attempts, p.lastFeedback, p.clearedRound, p.finished, p.stack])
  );
}

function miniCardOf(player, state) {
  const card = document.createElement('div');
  card.className = 'mini-card';
  if (player.finished) card.classList.add('done');
  if (!player.connected) card.classList.add('offline');

  const n = (state.roundSizes && state.roundSizes[player.round - 1]) || 3;

  const top = document.createElement('div');
  top.className = 'mini-top';
  const dot = document.createElement('span');
  dot.className = 'mini-dot';
  dot.style.background = player.color;
  dot.style.color = player.color;
  const name = document.createElement('span');
  name.className = 'mini-name';
  name.textContent = player.name;
  const roundPill = document.createElement('span');
  roundPill.className = 'mini-round';
  roundPill.textContent = player.finished ? '完成' : `第${player.round}回合`;
  top.appendChild(dot);
  top.appendChild(name);
  top.appendChild(roundPill);

  const scene = document.createElement('div');
  scene.className = 'mini-scene';
  const crate = document.createElement('div');
  crate.className = 'mini-crate';
  crate.textContent = '?';
  scene.appendChild(crate);

  const stack = document.createElement('div');
  stack.className = 'mini-stack';
  const step = 9;
  for (let i = 0; i < n; i += 1) {
    const slot = document.createElement('div');
    slot.className = 'mini-slot';
    slot.style.bottom = `${i * step + 2}px`;
    stack.appendChild(slot);
  }
  player.stack.forEach((id, index) => {
    if (!ITEMS[id]) return;
    const wrap = document.createElement('div');
    wrap.className = 'mini-can';
    wrap.style.bottom = `${index * step + 2}px`;
    wrap.appendChild(createCan(id, 'mini'));
    stack.appendChild(wrap);
  });
  scene.appendChild(stack);

  const foot = document.createElement('div');
  foot.className = 'mini-foot';
  const tries = document.createElement('span');
  tries.textContent = player.finished
    ? `用时 ${formatMs(player.finishMs || 0)}`
    : `尝试 ${player.attempts}`;
  const fb = document.createElement('span');
  fb.className = 'mini-fb';
  if (player.finished) {
    fb.classList.add('perfect');
    fb.textContent = '完成';
  } else if (player.clearedRound === player.round) {
    fb.classList.add('perfect');
    fb.textContent = '开箱中';
  } else if (player.lastFeedback === null || player.lastFeedback === undefined) {
    fb.textContent = '—';
  } else {
    fb.textContent = `${player.lastFeedback}/${n}`;
    if (player.lastFeedback === n) fb.classList.add('perfect');
    else if (player.lastFeedback > 0) fb.classList.add('partial');
    else fb.classList.add('zero');
  }
  foot.appendChild(tries);
  foot.appendChild(fb);

  card.appendChild(top);
  card.appendChild(scene);
  card.appendChild(foot);
  return card;
}

function renderRail() {
  const state = S.room;
  if (!state) return;
  const signature = railSignatureOf(state);
  if (signature === S.railSignature) return;
  S.railSignature = signature;

  const others = state.players.filter((p) => p.id !== S.youId);
  others.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished && b.finished) return (a.finishMs || 0) - (b.finishMs || 0);
    if (a.round !== b.round) return b.round - a.round;
    return (a.attempts || 0) - (b.attempts || 0);
  });

  railList.innerHTML = '';
  if (!others.length) {
    railEmpty.classList.remove('hidden');
    return;
  }
  railEmpty.classList.add('hidden');
  const frag = document.createDocumentFragment();
  others.forEach((p) => frag.appendChild(miniCardOf(p, state)));
  railList.appendChild(frag);
}

/* ======================= 计时 ======================= */
function updateTimer() {
  if (!S.startedAt) {
    hudTimer.textContent = '00:00';
    return;
  }
  let elapsed;
  if (S.myFinishMs !== null && S.myFinishMs !== undefined) {
    elapsed = S.myFinishMs;
  } else if (S.room && S.room.phase === 'finished') {
    elapsed = Math.max(0, S.finishedAt - S.startedAt);
  } else {
    elapsed = Math.max(0, Date.now() + S.serverOffset - S.startedAt);
  }
  hudTimer.textContent = formatMs(elapsed);
}

/* ======================= 交互：拾取 / 摆放 ======================= */
function isInteractive() {
  return S.phase === 'playing' && !S.cleared && !S.submitting && S.n > 0 && S.screen === 'game';
}

function ensureGhost(id) {
  if (!ghostEl) {
    ghostEl = document.createElement('div');
    ghostEl.className = 'ghost-can';
    ghostHolder.appendChild(ghostEl);
  }
  ghostEl.innerHTML = '';
  ghostEl.appendChild(createCan(id));
}

function moveGhost(x, y) {
  if (!ghostEl) return;
  ghostEl.style.left = `${x}px`;
  ghostEl.style.top = `${y}px`;
}

function clearPicked() {
  if (ghostEl) {
    ghostEl.remove();
    ghostEl = null;
  }
  S.picked = null;
  document.body.classList.remove('holding');
  hideInsertLine();
}

function pickItem(id, from) {
  if (from === 'tray') {
    const index = S.trayOrder.indexOf(id);
    if (index < 0) return false;
    S.trayOrder.splice(index, 1);
    S.picked = { id, from, fromIndex: index };
  } else {
    const index = S.stack.indexOf(id);
    if (index < 0) return false;
    S.stack.splice(index, 1);
    S.picked = { id, from, fromIndex: index };
  }
  ensureGhost(id);
  moveGhost(lastPointer.x, lastPointer.y);
  document.body.classList.add('holding');
  renderBoard();
  syncPreview();
  return true;
}

function returnPicked() {
  if (!S.picked) return;
  const { id, from, fromIndex } = S.picked;
  if (from === 'tray') {
    S.trayOrder.splice(clamp(fromIndex, 0, S.trayOrder.length), 0, id);
  } else {
    S.trayOrder.push(id);
  }
  clearPicked();
  renderBoard();
  syncPreview();
}

function placePicked(index) {
  if (!S.picked) return;
  const id = S.picked.id;
  const at = clamp(index, 0, S.stack.length);
  S.stack.splice(at, 0, id);
  clearPicked();
  renderBoard(id);
  syncPreview();
}

function getDropZone(x, y) {
  const target = document.elementFromPoint(x, y);
  if (!target) return null;
  if (target.closest('.stack-zone')) return 'stack';
  if (target.closest('.tray-zone')) return 'tray';
  return null;
}

function computeInsertIndex(clientY) {
  const rect = stackEl.getBoundingClientRect();
  const step = getStep();
  const bottomY = rect.bottom - STACK_PAD;
  const raw = (bottomY - clientY) / step;
  return clamp(Math.round(raw), 0, S.stack.length);
}

function updateInsertLine(x, y) {
  if (!S.picked) {
    hideInsertLine();
    return;
  }
  const zone = getDropZone(x, y);
  if (zone !== 'stack') {
    hideInsertLine();
    stackEl.classList.remove('drop-active');
    return;
  }
  stackEl.classList.add('drop-active');
  let line = stackEl.querySelector('.insert-line');
  if (!line) {
    line = document.createElement('div');
    line.className = 'insert-line';
    stackEl.appendChild(line);
  }
  const index = computeInsertIndex(y);
  line.style.bottom = `${index * getStep() + STACK_PAD - 1}px`;
}

function hideInsertLine() {
  const line = stackEl.querySelector('.insert-line');
  if (line) line.remove();
  stackEl.classList.remove('drop-active');
}

function syncPreview() {
  if (!S.roomCode || S.cleared) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    socket.emit('game:sync', { stack: S.stack.slice() });
  }, 140);
}

const lastPointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };

function onPointerDown(event) {
  lastPointer.x = event.clientX;
  lastPointer.y = event.clientY;
  if (!isInteractive()) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  const canEl = event.target.closest('.can');
  const boardCan = canEl && (canEl.closest('.tray-item') || canEl.closest('.stack-can'));

  if (S.picked) {
    gesture = {
      justPicked: false,
      startX: event.clientX,
      startY: event.clientY,
      moved: false
    };
    if (boardCan || event.target.closest('.stack-zone') || event.target.closest('.tray-zone')) {
      event.preventDefault();
    }
    moveGhost(event.clientX, event.clientY);
    return;
  }

  if (!boardCan) return;

  const from = canEl.closest('.tray-item') ? 'tray' : 'stack';
  const id = canEl.dataset.item;
  if (!pickItem(id, from)) return;
  gesture = {
    justPicked: true,
    startX: event.clientX,
    startY: event.clientY,
    moved: false
  };
  moveGhost(event.clientX, event.clientY);
  event.preventDefault();
}

function onPointerMove(event) {
  lastPointer.x = event.clientX;
  lastPointer.y = event.clientY;
  if (!S.picked) return;
  moveGhost(event.clientX, event.clientY);
  if (gesture) {
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (Math.hypot(dx, dy) > 7) gesture.moved = true;
  }
  updateInsertLine(event.clientX, event.clientY);
  if (event.cancelable) event.preventDefault();
}

function onPointerUp(event) {
  if (!S.picked) {
    gesture = null;
    hideInsertLine();
    return;
  }
  const g = gesture;
  gesture = null;
  const zone = getDropZone(event.clientX, event.clientY);

  if (g && g.justPicked && !g.moved) {
    hideInsertLine();
    return;
  }

  if (zone === 'stack') {
    const index = computeInsertIndex(event.clientY);
    placePicked(index);
    return;
  }
  if (zone === 'tray') {
    returnPicked();
    return;
  }
  if (g && g.moved) {
    returnPicked();
    return;
  }
  hideInsertLine();
}

/* ======================= 提交 ======================= */
function submitGuess() {
  if (!isInteractive() || S.submitting) return;
  if (S.stack.length !== S.n) {
    showToast(`还需要放上 ${S.n - S.stack.length} 罐汽水`, true);
    return;
  }
  if (S.picked) returnPicked();

  S.submitting = true;
  renderControls();

  emitAck('game:submit', { items: S.stack.slice() }, (res) => {
    S.submitting = false;
    if (!res) {
      showToast('提交超时，请检查网络后重试', true);
      renderControls();
      return;
    }
    if (!res.ok) {
      showToast(res.error || '提交失败', true);
      renderControls();
      return;
    }

    S.attempts = Number(res.attempts) || S.attempts + 1;
    S.feedback = { correct: res.correct, total: res.total };
    S.history.push(res.correct);

    if (res.cleared) {
      S.cleared = true;
      S.final = !!res.final;
      openCrate(Array.isArray(res.secret) ? res.secret : []);
      if (res.final) S.victoryDelayUntil = Date.now() + 1700;
      if (usesCompactLayout()) {
        setTimeout(() => {
          crateEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      }
    }

    renderHud();
    renderAttempts();
    renderFeedback(true);
    renderControls();
    syncPreview();
    if (S.room) {
      S.railSignature = '';
      renderRail();
    }
  });
}

/* ======================= 胜利结算 ======================= */
function renderVictory(state) {
  const players = state.players.slice();
  players.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished && b.finished) return (a.finishMs || 0) - (b.finishMs || 0);
    if (a.round !== b.round) return b.round - a.round;
    return (a.attempts || 0) - (b.attempts || 0);
  });
  const champion =
    state.players.find((p) => p.id === state.championId) || players[0] || null;

  if (!champion) return;
  victoryName.textContent = champion.id === S.youId ? `${champion.name}（你）` : champion.name;
  victoryTime.textContent = `用时 ${formatMs(champion.finishMs || 0)}`;
  victorySub.textContent =
    champion.id === S.youId
      ? '你率先完成全部 4 个回合，赢得本局冠军'
      : `${champion.name} 率先完成全部 4 个回合`;

  victoryRank.innerHTML = '';
  players.forEach((p, index) => {
    const row = document.createElement('div');
    row.className = 'podium-row';
    if (index === 0) row.classList.add('first');
    if (p.id === S.youId) row.classList.add('me');
    row.style.animationDelay = `${Math.min(index * 60, 420)}ms`;

    const rank = document.createElement('span');
    rank.className = 'rank-badge';
    rank.textContent = String(index + 1);

    const dot = document.createElement('span');
    dot.className = 'p-dot';
    dot.style.background = p.color;

    const name = document.createElement('span');
    name.className = 'p-name';
    name.textContent = p.name;
    if (p.id === S.youId) {
      const small = document.createElement('small');
      small.textContent = '你';
      name.appendChild(small);
    }

    const result = document.createElement('span');
    result.className = 'p-result';
    if (p.finished) {
      result.textContent = `${formatMs(p.finishMs || 0)} 完成`;
    } else {
      result.textContent = `第 ${p.round} 回合 · ${p.attempts} 次尝试`;
    }

    row.appendChild(rank);
    row.appendChild(dot);
    row.appendChild(name);
    row.appendChild(result);

    if (p.id === state.championId) {
      const crown = document.createElement('span');
      crown.className = 'crown';
      crown.textContent = '冠军';
      row.appendChild(crown);
    }
    victoryRank.appendChild(row);
  });

  replayBtn.classList.toggle('hidden', !S.host);
}

/* ======================= Socket 事件 ======================= */
socket.on('connect', () => {
  S.connected = true;
  const session = readSession();
  if (session) {
    emitAck('room:rejoin', session, (res) => {
      if (res && res.ok) {
        enterRoom(res);
      } else {
        clearSession();
        setScreen('entry');
        entryTip.textContent = '上次的房间已关闭，请重新创建或加入房间。';
      }
    });
  }
});

socket.on('disconnect', () => {
  S.connected = false;
  if (S.screen !== 'entry') {
    showToast('连接已断开，正在尝试重连…', true);
  }
});

socket.on('room:state', (state) => {
  applyState(state);
});

socket.on('game:round', (data) => {
  beginRound(data);
});

/* ======================= 事件绑定 ======================= */
createBtn.addEventListener('click', createRoom);
joinBtn.addEventListener('click', joinRoom);
startBtn.addEventListener('click', () => {
  if (!S.host) return;
  startBtn.disabled = true;
  emitAck('game:start', {}, (res) => {
    startBtn.disabled = false;
    if (!res || !res.ok) showToast((res && res.error) || '开始失败', true);
  });
});
copyLink.addEventListener('click', copyInvite);
confirmBtn.addEventListener('click', submitGuess);
resetBtn.addEventListener('click', () => {
  if (!isInteractive()) return;
  if (S.picked) returnPicked();
  S.stack.forEach((id) => S.trayOrder.push(id));
  S.stack = [];
  renderBoard();
  syncPreview();
});

replayBtn.addEventListener('click', () => {
  if (!S.host) return;
  replayBtn.disabled = true;
  emitAck('room:restart', {}, (res) => {
    replayBtn.disabled = false;
    if (!res || !res.ok) {
      showToast((res && res.error) || '开始新一局失败', true);
      return;
    }
    victoryEl.classList.add('hidden');
    S.victoryDelayUntil = 0;
  });
});

leaveBtn.addEventListener('click', () => {
  socket.emit('room:leave');
  clearSession();
  window.location.href = '/';
});

nameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') createRoom();
});

codeInput.addEventListener('input', () => {
  codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
});

codeInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') joinRoom();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && S.picked) returnPicked();
});

document.addEventListener('pointerdown', onPointerDown, { passive: false });
window.addEventListener('pointermove', onPointerMove, { passive: false });
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerUp);

setInterval(updateTimer, 200);

/* ======================= 启动 ======================= */
function boot() {
  if (started) return;
  started = true;
  buildHeroCans();
  initEntry();
  setScreen('entry');
  renderFeedback(false);
  renderAttempts();
  closeCrate();
  victoryEl.classList.add('hidden');
  const session = readSession();
  if (session) entryTip.textContent = '正在尝试恢复上次的房间…';
}

boot();
