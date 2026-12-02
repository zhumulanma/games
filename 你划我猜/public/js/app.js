import { createGameScene } from './scene3d.js';

const socket = io();

const COLORS = ['#1f2937', '#ef4444', '#f97316', '#eab308', '#22c55e', '#0ea5e9', '#6366f1', '#a855f7', '#ec4899', '#ffffff'];
const EMOJIS = [
  // 微信风格表情
  '😃', '😄', '😁', '😆', '😅', '🤣', '🙂', '🙃', '😉', '😊',
  '😇', '🥰', '🤩', '😘', '😋', '😛', '😜', '🤪', '😝', '🤑',
  '🤗', '🤭', '🤫', '🤐', '🤨', '😐', '😑', '😶', '😏', '😒',
  '🙄', '😬', '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒',
  '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '🤯', '🤠',
  '🥳', '🤓', '🧐', '😕', '😟', '🙁', '😮', '😲', '😳', '🥺',
  // 手势与心
  '👋', '✌️', '🤞', '🤟', '🤙', '👌', '✊', '👊', '💪', '💔', '💯', '🖐️',
  // 常用图案
  '😀', '😂', '😍', '😎', '😭', '😡', '😱', '🤔', '👍', '👎',
  '👏', '🙏', '❤️', '⭐', '🔥', '💧', '☀️', '🌙', '☁️', '🌈',
  '🌳', '🌸', '🍎', '🍌', '🍜', '🍺', '🐶', '🐱', '🐭', '🐰',
  '🐯', '🐲', '🐍', '🐴', '🐑', '🐵', '🐔', '🐦', '🐟', '🐘',
  '🦋', '🚗', '🚢', '✈️', '🏠', '🏰', '⛰️', '🌊', '⚔️', '🏹',
  '📚', '✍️', '🎵', '⚽', '🏀', '🎁', '💡', '🔑', '⏰', '❄️',
  '☂️', '🌞', '👑', '💀', '🎈', '🎂', '🍉', '🍞', '🥢'
];

const $ = (id) => document.getElementById(id);

const els = {
  lobby: $('lobby'),
  game: $('game'),
  lobbyForms: $('lobbyForms'),
  lobbyMenu: $('lobbyMenu'),
  createPanelWrap: $('createPanelWrap'),
  joinPanelWrap: $('joinPanelWrap'),
  menuCreateBtn: $('menuCreateBtn'),
  menuJoinBtn: $('menuJoinBtn'),
  backToMenuBtn: $('backToMenuBtn'),
  createName: $('createName'),
  joinName: $('joinName'),
  joinCode: $('joinCode'),
  targetScore: $('targetScore'),
  allowDraw: $('allowDraw'),
  createBtn: $('createBtn'),
  joinBtn: $('joinBtn'),
  lobbyRoom: $('lobbyRoom'),
  lobbyCode: $('lobbyCode'),
  roomQr: $('roomQr'),
  roomQrUrl: $('roomQrUrl'),
  lobbyPlayers: $('lobbyPlayers'),
  roomTargetScore: $('roomTargetScore'),
  roomAllowDraw: $('roomAllowDraw'),
  hostTag: $('hostTag'),
  lobbyHint: $('lobbyHint'),
  startBtn: $('startBtn'),
  copyCodeBtn: $('copyCodeBtn'),
  leaveLobbyBtn: $('leaveLobbyBtn'),
  sceneContainer: $('sceneContainer'),
  gameRoomCode: $('gameRoomCode'),
  roleChip: $('roleChip'),
  exitBtn: $('exitBtn'),
  qCategory: $('qCategory'),
  qText: $('qText'),
  qHint: $('qHint'),
  questionCard: $('questionCard'),
  scorePill: $('scorePill'),
  skipBtn: $('skipBtn'),
  swapBtn: $('swapBtn'),
  boardPanel: $('boardPanel'),
  drawCanvasPlaceholder: $('drawCanvas'),
  brushTools: $('brushTools'),
  brushColor: $('brushColor'),
  brushSize: $('brushSize'),
  colorPalette: $('colorPalette'),
  emojiPalette: $('emojiPalette'),
  clearBoardBtn: $('clearBoardBtn'),
  boardTip: $('boardTip'),
  collapseBoardBtn: $('collapseBoardBtn'),
  collapsedBoardBar: $('collapsedBoardBar'),
  expandBoardBtn: $('expandBoardBtn'),
  feedbackEmojiPalette: $('feedbackEmojiPalette'),
  answerBar: $('answerBar'),
  answerInput: $('answerInput'),
  answerBtn: $('answerBtn'),
  answerHint: $('answerHint'),
  requestBanner: $('requestBanner'),
  bottomBar: $('bottomBar'),
  toastRoot: $('toastRoot'),
  modalRoot: $('modalRoot'),
  modalTitle: $('modalTitle'),
  modalText: $('modalText'),
  modalAccept: $('modalAccept'),
  modalReject: $('modalReject'),
  endOverlay: $('endOverlay'),
  winnerTitle: $('winnerTitle'),
  endTeams: $('endTeams'),
  backLobbyBtn: $('backLobbyBtn'),
  leaveGameBtn: $('leaveGameBtn')
};

const session = {
  lobby: null,
  game: null,
  screen: 'lobby'
};

let scene = null;
let drawCtx = null;
let currentTeamIndex = null;
let lastQuestionSeq = null;
let lastQuestionKey = null;
let lastIsDrawer = null;
let isDrawer = false;
let modalRequestId = null;
let myId = null;

const brush = {
  tool: 'brush',
  color: '#1f2937',
  size: 8,
  emoji: null
};

let pointerActive = false;
let lastPoint = null;
let lastSentPoint = null;
let pendingPoints = [];
let lastFlushAt = 0;

let boardCollapsed = true;
let latestAnswer = '';
let answerBadge = false;
let feedbackTimer = null;

function showScreen(name) {
  session.screen = name;
  const isGame = name === 'game';
  els.lobby.hidden = isGame;
  els.game.hidden = !isGame;
  if (isGame && scene) {
    requestAnimationFrame(() => scene.resize());
  }
}

function toast(message, kind = '') {
  const node = document.createElement('div');
  node.className = `toast ${kind}`.trim();
  node.textContent = message;
  els.toastRoot.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translateY(-6px)';
    node.style.transition = 'all .3s ease';
    setTimeout(() => node.remove(), 320);
  }, 2100);
}

function emitAck(event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (result) => resolve(result || { ok: false, error: '服务器无响应' }));
  });
}

/* ===================== 大厅逻辑 ===================== */
const randomName = `玩家${Math.floor(100 + Math.random() * 900)}`;
els.createName.value = randomName;
els.joinName.value = randomName;

function showLobbyMenu() {
  els.lobbyMenu.hidden = false;
  els.createPanelWrap.hidden = true;
  els.joinPanelWrap.hidden = true;
  els.backToMenuBtn.hidden = true;
}

function showLobbyPanel(panel) {
  els.lobbyMenu.hidden = true;
  els.createPanelWrap.hidden = panel !== 'create';
  els.joinPanelWrap.hidden = panel !== 'join';
  els.backToMenuBtn.hidden = false;
  const target = panel === 'create' ? els.createName : els.joinCode;
  if (target) target.focus();
}

els.menuCreateBtn.addEventListener('click', () => showLobbyPanel('create'));
els.menuJoinBtn.addEventListener('click', () => showLobbyPanel('join'));
els.backToMenuBtn.addEventListener('click', showLobbyMenu);
showLobbyMenu();

let joinBasePromise = null;

function getJoinBase() {
  if (!joinBasePromise) {
    joinBasePromise = (async () => {
      const host = location.hostname;
      if (host && host !== 'localhost' && host !== '127.0.0.1') return location.origin;
      try {
        const res = await fetch('/api/server-info');
        if (res.ok) {
          const info = await res.json();
          if (info && info.lanUrl) return info.lanUrl;
        }
      } catch (err) {
        // 保留当前地址作为兜底
      }
      return location.origin;
    })();
  }
  return joinBasePromise;
}

async function updateRoomQr(code) {
  if (!els.roomQr || !code) return;
  const base = await getJoinBase();
  if (!session.lobby || session.lobby.code !== code) return;
  const url = `${base.replace(/\/$/, '')}/join/${code}`;
  els.roomQr.src = `/api/qr?text=${encodeURIComponent(url)}`;
  els.roomQrUrl.textContent = url;
}

function readJoinCodeFromUrl() {
  const match = location.pathname.match(/^\/join\/([A-Za-z0-9]{3,8})\/?$/);
  if (match) return match[1].toUpperCase();
  const param = new URLSearchParams(location.search).get('room');
  if (!param) return '';
  return param.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
}

async function autoJoinFromUrl() {
  const code = readJoinCodeFromUrl();
  if (!code) return;
  showLobbyPanel('join');
  els.joinCode.value = code;
  history.replaceState({}, '', '/');
  const result = await emitAck('room:join', { code, name: els.joinName.value || randomName });
  if (!result.ok) {
    toast(result.error || '加入失败', 'bad');
    showLobbyPanel('join');
    els.joinCode.value = code;
  }
}

autoJoinFromUrl();

els.createBtn.addEventListener('click', async () => {
  els.createBtn.disabled = true;
  const result = await emitAck('room:create', {
    name: els.createName.value,
    targetScore: Number(els.targetScore.value),
    allowDraw: els.allowDraw.checked
  });
  els.createBtn.disabled = false;
  if (!result.ok) return toast(result.error || '创建失败', 'bad');
});

els.joinBtn.addEventListener('click', async () => {
  const code = els.joinCode.value.trim().toUpperCase();
  if (!code) return toast('请输入房间号', 'bad');
  els.joinBtn.disabled = true;
  const result = await emitAck('room:join', { code, name: els.joinName.value });
  els.joinBtn.disabled = false;
  if (!result.ok) return toast(result.error || '加入失败', 'bad');
});

els.leaveLobbyBtn.addEventListener('click', () => {
  socket.emit('room:leave');
  resetLobbyPanel();
});

els.copyCodeBtn.addEventListener('click', async () => {
  const code = session.lobby ? session.lobby.code : '';
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    toast('房间号已复制', 'good');
  } catch {
    toast(`房间号：${code}`, 'gold');
  }
});

els.startBtn.addEventListener('click', () => {
  socket.emit('room:start');
});

els.roomTargetScore.addEventListener('change', () => {
  if (!isHost()) return;
  socket.emit('room:update_settings', { targetScore: Number(els.roomTargetScore.value) });
});

els.roomAllowDraw.addEventListener('change', () => {
  if (!isHost()) return;
  socket.emit('room:update_settings', { allowDraw: els.roomAllowDraw.checked });
});

function isHost() {
  return Boolean(session.lobby && session.lobby.hostId === socket.id);
}

function resetLobbyPanel() {
  els.lobbyRoom.hidden = true;
  els.lobbyForms.hidden = false;
  showLobbyMenu();
  session.lobby = null;
  showScreen('lobby');
}

function renderLobby(state) {
  session.lobby = state;
  els.lobbyForms.hidden = true;
  els.lobbyRoom.hidden = false;
  els.lobbyCode.textContent = state.code;
  updateRoomQr(state.code);

  els.roomTargetScore.value = String(state.settings.targetScore);
  els.roomAllowDraw.checked = state.settings.allowDraw !== false;
  const host = state.hostId === socket.id;
  els.roomTargetScore.disabled = !host;
  els.roomAllowDraw.disabled = !host;
  els.hostTag.textContent = host ? '你是房主' : '房主可修改设置';

  const teams = new Map();
  state.players.forEach((player) => {
    if (!teams.has(player.teamIndex)) teams.set(player.teamIndex, []);
    teams.get(player.teamIndex).push(player);
  });
  const count = state.players.length;
  const teamTotal = Math.max(1, Math.ceil(count / 2));

  els.lobbyPlayers.innerHTML = '';
  for (let i = 0; i < teamTotal; i += 1) {
    const members = teams.get(i) || [];
    const slot = document.createElement('div');
    slot.className = 'team-slot';
    const title = document.createElement('div');
    title.className = 'team-title';
    title.innerHTML = `<b>第${i + 1}队</b><span>${members.length}/2</span>`;
    slot.appendChild(title);
    ['drawer', 'guesser'].forEach((role, index) => {
      const player = members[index];
      const row = document.createElement('div');
      row.className = `player-row${player && player.id === socket.id ? ' me' : ''}${player ? '' : ' empty'}`;
      if (player) {
        row.innerHTML = `<span class="dot"></span><span>${escapeHtml(player.name)}</span><span class="role">${role === 'drawer' ? '比划' : '猜题'}</span>`;
      } else {
        row.innerHTML = `<span class="dot" style="background:#3a4a5c"></span><span>等待玩家…</span><span class="role">${role === 'drawer' ? '比划' : '猜题'}</span>`;
      }
      slot.appendChild(row);
    });
    els.lobbyPlayers.appendChild(slot);
  }

  const canStart = state.canStart;
  els.startBtn.hidden = !host;
  els.startBtn.disabled = !canStart;
  if (!canStart) {
    if (count < 2) els.lobbyHint.textContent = `至少需要 2 人才能开始（当前 ${count} 人）`;
    else if (count % 2 !== 0) els.lobbyHint.textContent = `人数必须为偶数（当前 ${count} 人）`;
    else els.lobbyHint.textContent = '等待房主开始…';
  } else {
    els.lobbyHint.textContent = host ? `已就绪，共 ${count} 人 / ${count / 2} 队` : '等待房主开始…';
  }
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

/* ===================== 场景与画板 ===================== */
function ensureScene() {
  if (scene) return;
  scene = createGameScene(els.sceneContainer);
  drawCtx = scene.drawCtx;
  scene.drawCanvas.id = 'drawCanvas';
  if (els.drawCanvasPlaceholder && els.drawCanvasPlaceholder !== scene.drawCanvas) {
    els.drawCanvasPlaceholder.replaceWith(scene.drawCanvas);
  }
  setupDrawing();
  requestAnimationFrame(() => scene.resize());
}

function setupDrawing() {
  const canvas = scene.drawCanvas;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerUp);
}

function pointFromEvent(event) {
  const canvas = scene.drawCanvas;
  const rect = canvas.getBoundingClientRect();
  return {
    x: clamp01((event.clientX - rect.left) / rect.width),
    y: clamp01((event.clientY - rect.top) / rect.height)
  };
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function onPointerDown(event) {
  if (!isDrawer || !canDrawNow()) return;
  event.preventDefault();
  const canvas = scene.drawCanvas;
  try { canvas.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  const point = pointFromEvent(event);

  if (brush.emoji) {
    const size = stampSize();
    drawStampLocal(brush.emoji, point.x, point.y, size);
    socket.emit('draw:stamp', { emoji: brush.emoji, x: point.x, y: point.y, size });
    scene.refreshBoard();
    return;
  }

  if (session.game && session.game.settings.allowDraw === false) return;

  pointerActive = true;
  lastPoint = point;
  lastSentPoint = point;
  pendingPoints = [point];
  lastFlushAt = performance.now();
  drawDot(point);
  scene.refreshBoard();
}

function onPointerMove(event) {
  if (!pointerActive || !isDrawer) return;
  event.preventDefault();
  const point = pointFromEvent(event);
  if (!lastPoint) {
    lastPoint = point;
    return;
  }
  drawSegment(lastPoint, point);
  pendingPoints.push(point);
  lastPoint = point;
  scene.refreshBoard();

  const now = performance.now();
  if (now - lastFlushAt > 35) {
    flushStroke();
    lastFlushAt = now;
  }
}

function onPointerUp(event) {
  if (!pointerActive) return;
  if (event) {
    try { scene.drawCanvas.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
  }
  pointerActive = false;
  flushStroke();
  lastPoint = null;
  lastSentPoint = null;
}

function flushStroke() {
  if (pendingPoints.length === 0) return;
  const points = pendingPoints;
  pendingPoints = [];
  if (lastSentPoint) points.unshift(lastSentPoint);
  lastSentPoint = points[points.length - 1];
  if (points.length === 1) {
    const p = points[0];
    socket.emit('draw:stroke', {
      mode: 'draw',
      color: brush.color,
      width: brush.size,
      points: [{ x: p.x - 0.0008, y: p.y }, { x: p.x + 0.0008, y: p.y }]
    });
    return;
  }
  socket.emit('draw:stroke', {
    mode: 'draw',
    color: brush.color,
    width: brush.size,
    points
  });
}

function canDrawNow() {
  return Boolean(isDrawer && session.game && session.game.status === 'playing');
}

function stampSize() {
  return 0.055 + (brush.size / 36) * 0.13;
}

function drawDot(point) {
  if (!drawCtx) return;
  const w = scene.drawCanvas.width;
  const h = scene.drawCanvas.height;
  drawCtx.save();
  drawCtx.fillStyle = brush.color;
  drawCtx.beginPath();
  drawCtx.arc(point.x * w, point.y * h, Math.max(1, brush.size / 2), 0, Math.PI * 2);
  drawCtx.fill();
  drawCtx.restore();
}

function drawSegment(from, to) {
  if (!drawCtx) return;
  const w = scene.drawCanvas.width;
  const h = scene.drawCanvas.height;
  drawCtx.save();
  drawCtx.strokeStyle = brush.color;
  drawCtx.lineWidth = brush.size;
  drawCtx.lineCap = 'round';
  drawCtx.lineJoin = 'round';
  drawCtx.beginPath();
  drawCtx.moveTo(from.x * w, from.y * h);
  drawCtx.lineTo(to.x * w, to.y * h);
  drawCtx.stroke();
  drawCtx.restore();
}

function drawStrokeRemote(payload) {
  if (!scene || !drawCtx) return;
  const points = Array.isArray(payload.points) ? payload.points : [];
  if (points.length === 0) return;
  const w = scene.drawCanvas.width;
  const h = scene.drawCanvas.height;
  const color = typeof payload.color === 'string' ? payload.color : '#222';
  const width = Math.min(60, Math.max(1, Number(payload.width) || 8));
  drawCtx.save();
  drawCtx.strokeStyle = color;
  drawCtx.lineWidth = width;
  drawCtx.lineCap = 'round';
  drawCtx.lineJoin = 'round';
  drawCtx.beginPath();
  points.forEach((p, index) => {
    const x = clamp01(p.x) * w;
    const y = clamp01(p.y) * h;
    if (index === 0) drawCtx.moveTo(x, y);
    else drawCtx.lineTo(x, y);
    if (points.length === 1) drawCtx.lineTo(x + 0.1, y);
  });
  drawCtx.stroke();
  drawCtx.restore();
  scene.refreshBoard();
}

function drawStampLocal(emoji, x, y, size) {
  if (!scene || !drawCtx) return;
  const w = scene.drawCanvas.width;
  const h = scene.drawCanvas.height;
  drawCtx.save();
  drawCtx.font = `${Math.round(size * h)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
  drawCtx.textAlign = 'center';
  drawCtx.textBaseline = 'middle';
  drawCtx.fillText(emoji, x * w, y * h);
  drawCtx.restore();
}

/* ===================== 游戏渲染 ===================== */
function renderGame(state) {
  session.game = state;
  myId = state.you ? state.you.id : socket.id;
  if (!state.you) return;

  showScreen('game');
  ensureScene();

  const me = state.you;
  const myTeam = state.teams.find((team) => team.index === me.teamIndex);
  if (!myTeam) return;

  isDrawer = me.role === 'drawer';
  currentTeamIndex = me.teamIndex;

  if (lastIsDrawer !== isDrawer) {
    lastIsDrawer = isDrawer;
    boardCollapsed = true;
    latestAnswer = '';
    answerBadge = false;
    clearTimeout(feedbackTimer);
    if (scene) scene.setMateBubble(null);
    const mateName = isDrawer ? myTeam.guesserName : myTeam.drawerName;
    scene.setRole(me.role, { mateName });
    if (!isDrawer) lastQuestionKey = null;
  }

  const question = myTeam.question;
  if (question) {
    if (question.seq !== lastQuestionSeq) {
      lastQuestionSeq = question.seq;
      scene.clearDrawCanvas();
      scene.refreshBoard();
      boardCollapsed = true;
      latestAnswer = '';
      answerBadge = false;
      clearTimeout(feedbackTimer);
      scene.setMateBubble(null);
    }
    const key = `${question.seq}:${question.text || ''}:${isDrawer}`;
    if (key !== lastQuestionKey) {
      lastQuestionKey = key;
      scene.setQuestion(isDrawer ? question : null);
    }
    els.qCategory.textContent = question.category || '题目';
    if (isDrawer) {
      els.qText.textContent = question.text || '';
      els.qText.classList.remove('guess');
      els.qHint.textContent = '你是比划人：不能说话、不能打字，把题意画出来';
      els.answerHint.textContent = `答案共 ${question.chars} 个字`;
    } else {
      els.qText.textContent = `${question.chars} 个字`;
      els.qText.classList.add('guess');
      els.qHint.textContent = '你是猜题人：看画板，把答案输入到下方';
      els.answerHint.textContent = `答案共 ${question.chars} 个字 · 已答对 ${myTeam.score} 题`;
    }
  } else {
    els.qText.textContent = '等待题目…';
    els.qCategory.textContent = '——';
    els.qHint.textContent = '';
  }

  els.gameRoomCode.textContent = state.code;
  els.roleChip.textContent = isDrawer ? '你是比划人' : '你是猜题人';
  els.roleChip.classList.toggle('guesser', !isDrawer);
  els.scorePill.textContent = `${myTeam.score} / ${state.settings.targetScore}`;

  const playing = state.status === 'playing';
  refreshBoardPanels();
  els.answerBar.hidden = !(playing && !isDrawer);
  els.brushTools.hidden = state.settings.allowDraw === false;
  if (state.settings.allowDraw === false && !brush.emoji && brush.tool !== 'stamp') {
    brush.emoji = EMOJIS[0];
    brush.tool = 'stamp';
    refreshEmojiSelection();
    markToolButtons();
  }
  els.boardTip.textContent = state.settings.allowDraw === false
    ? '房主已禁用自由绘画：只能从右侧选择表情贴纸，点击画板放置'
    : '按住鼠标/手指在画板上绘制；选择表情后点击画板放置';

  const mate = myTeam.players.find((p) => p.role !== me.role) ||
    myTeam.players.find((p) => p.id !== myId);
  const partnerOnline = !mate || mate.online !== false;
  const hasPending = Boolean(myTeam.pending);
  els.skipBtn.disabled = !playing || hasPending || !partnerOnline;
  els.swapBtn.disabled = !playing || hasPending || myTeam.swapPending || !partnerOnline;

  renderRequestUI(myTeam);
  renderBottomBar(state);
  renderEndOverlay(state);
}

function refreshBoardPanels() {
  const playing = Boolean(session.game && session.game.status === 'playing');
  const showBoard = playing && isDrawer;
  els.boardPanel.hidden = !showBoard || boardCollapsed;
  els.collapsedBoardBar.hidden = !showBoard || !boardCollapsed;
  els.questionCard.hidden = Boolean(playing && isDrawer && boardCollapsed);
  if (isDrawer && scene) scene.setFocusMate(boardCollapsed && playing);
  if (showBoard && boardCollapsed && latestAnswer) {
    scene && scene.setMateBubble({ type: 'answer', text: latestAnswer });
    answerBadge = false;
  } else if (isDrawer) {
    scene && scene.setMateBubble(null);
  }
  els.collapseBoardBtn.textContent = answerBadge && !boardCollapsed ? '收起画板 · 新答案' : '收起画板';
}

function renderRequestUI(myTeam) {
  const pending = myTeam.pending;
  if (pending) {
    if (pending.toId === socket.id) {
      showRequestModal(pending);
      els.requestBanner.hidden = true;
    } else {
      hideRequestModal();
      els.requestBanner.hidden = false;
      els.requestBanner.textContent = pending.type === 'skip'
        ? '已请求跳过本题，等待队友同意…'
        : '已请求交换身份，等待队友同意…';
    }
  } else {
    hideRequestModal();
    if (myTeam.swapPending) {
      els.requestBanner.hidden = false;
      els.requestBanner.textContent = '已约定：本题结束后交换身份';
    } else {
      els.requestBanner.hidden = true;
    }
  }
}

function showRequestModal(pending) {
  if (modalRequestId === pending.id && !els.modalRoot.hidden) return;
  modalRequestId = pending.id;
  els.modalTitle.textContent = pending.type === 'skip' ? '队友请求跳过本题' : '队友请求交换身份';
  els.modalText.textContent = pending.type === 'skip'
    ? `${pending.fromName} 想跳过这道题，你同意吗？跳过不计分。`
    : `${pending.fromName} 想和你交换身份，同意后将在本题结束时交换。`;
  els.modalRoot.hidden = false;
}

function hideRequestModal() {
  modalRequestId = null;
  els.modalRoot.hidden = true;
}

els.modalAccept.addEventListener('click', () => respondRequest(true));
els.modalReject.addEventListener('click', () => respondRequest(false));

function respondRequest(accept) {
  if (!modalRequestId) return;
  socket.emit('game:respond', { id: modalRequestId, accept });
  hideRequestModal();
}

function renderBottomBar(state) {
  els.bottomBar.innerHTML = '';
  state.teams.forEach((team) => {
    const mine = state.you && team.index === state.you.teamIndex;
    const card = document.createElement('div');
    card.className = `team-card${mine ? ' mine' : ''}`;
    const q = team.question;
    let qLabel = '—';
    if (q) qLabel = q.text ? `${q.category} · ${q.text}` : `${q.category} · ${q.chars} 个字（隐藏）`;
    card.innerHTML = `
      <div class="tc-head">
        <span class="tc-name">${mine ? '你的队伍 · ' : ''}第${team.index + 1}队</span>
        <span class="tc-score">${team.score} 题</span>
      </div>
      <div class="tc-q${q && !q.text ? ' hidden' : ''}">${escapeHtml(qLabel)}</div>
      <div class="tc-people">比划：${escapeHtml(team.drawerName || '—')} · 猜题：${escapeHtml(team.guesserName || '—')}</div>
    `;
    els.bottomBar.appendChild(card);
  });
}

function renderEndOverlay(state) {
  if (state.status !== 'ended' || state.winner == null) {
    els.endOverlay.hidden = true;
    return;
  }
  const winnerTeam = state.teams.find((team) => team.index === state.winner);
  els.winnerTitle.textContent = winnerTeam ? `第${winnerTeam.index + 1}队获胜！` : '游戏结束';
  els.endTeams.innerHTML = '';
  const sorted = state.teams.slice().sort((a, b) => b.score - a.score);
  sorted.forEach((team) => {
    const row = document.createElement('div');
    row.className = `end-team${team.index === state.winner ? ' winner' : ''}`;
    row.innerHTML = `
      <span>${team.index === state.winner ? '🏆 ' : ''}第${team.index + 1}队 · ${escapeHtml(team.players.map((p) => p.name).join(' / '))}</span>
      <span class="et-score">${team.score} 题</span>
    `;
    els.endTeams.appendChild(row);
  });
  const host = state.hostId === socket.id;
  els.backLobbyBtn.hidden = !host;
  els.endOverlay.hidden = false;
}

/* ===================== 按钮/工具 ===================== */
els.skipBtn.addEventListener('click', () => {
  socket.emit('game:request', { type: 'skip' });
});
els.swapBtn.addEventListener('click', () => {
  socket.emit('game:request', { type: 'swap' });
});

els.answerBtn.addEventListener('click', submitAnswer);
els.answerInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') submitAnswer();
});

function submitAnswer() {
  const text = els.answerInput.value.trim();
  if (!text) return;
  socket.emit('answer:submit', { text });
}

els.clearBoardBtn.addEventListener('click', () => {
  if (!scene || !isDrawer) return;
  scene.clearDrawCanvas();
  scene.refreshBoard();
  socket.emit('draw:clear');
});

els.collapseBoardBtn.addEventListener('click', () => {
  if (!isDrawer) return;
  boardCollapsed = true;
  refreshBoardPanels();
});

els.expandBoardBtn.addEventListener('click', () => {
  boardCollapsed = false;
  if (scene) scene.setMateBubble(null);
  refreshBoardPanels();
});

function buildFeedbackPalette() {
  els.feedbackEmojiPalette.innerHTML = '';
  EMOJIS.forEach((emoji) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = emoji;
    btn.title = `发送 ${emoji}`;
    btn.addEventListener('click', () => {
      socket.emit('answer:feedback', { emoji });
      toast(`已发送反馈 ${emoji}`, 'gold');
    });
    els.feedbackEmojiPalette.appendChild(btn);
  });
}

function buildToolbar() {
  els.colorPalette.innerHTML = '';
  COLORS.forEach((color) => {
    const btn = document.createElement('button');
    btn.style.background = color;
    btn.title = color;
    btn.dataset.color = color;
    if (color === brush.color) btn.classList.add('active');
    btn.addEventListener('click', () => {
      brush.color = color;
      brush.tool = 'brush';
      brush.emoji = null;
      els.brushColor.value = color;
      markToolButtons();
      refreshPaletteSelection();
    });
    els.colorPalette.appendChild(btn);
  });

  els.emojiPalette.innerHTML = '';
  EMOJIS.forEach((emoji) => {
    const btn = document.createElement('button');
    btn.textContent = emoji;
    btn.dataset.emoji = emoji;
    btn.addEventListener('click', () => {
      if (brush.emoji === emoji) {
        brush.emoji = null;
      } else {
        brush.emoji = emoji;
        brush.tool = 'stamp';
      }
      refreshEmojiSelection();
      markToolButtons();
    });
    els.emojiPalette.appendChild(btn);
  });

  refreshPaletteSelection();
}

function refreshPaletteSelection() {
  els.colorPalette.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.color === brush.color);
  });
}

function refreshEmojiSelection() {
  els.emojiPalette.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.emoji === brush.emoji);
  });
}

function markToolButtons() {
  document.querySelectorAll('.tool[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', !brush.emoji && btn.dataset.tool === brush.tool);
  });
}

document.querySelectorAll('.tool[data-tool]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.tool === 'brush' && session.game && session.game.settings.allowDraw === false) return;
    brush.tool = btn.dataset.tool;
    brush.emoji = null;
    refreshEmojiSelection();
    if (brush.tool === 'eraser') {
      brush.color = '#f8f6ef';
    } else {
      brush.color = els.brushColor.value;
    }
    markToolButtons();
    refreshPaletteSelection();
  });
});

els.brushColor.addEventListener('input', () => {
  brush.color = els.brushColor.value;
  brush.tool = 'brush';
  brush.emoji = null;
  refreshEmojiSelection();
  markToolButtons();
  refreshPaletteSelection();
});

els.brushSize.addEventListener('input', () => {
  brush.size = Number(els.brushSize.value) || 8;
});

els.backLobbyBtn.addEventListener('click', () => {
  socket.emit('room:reset');
});

els.leaveGameBtn.addEventListener('click', () => {
  leaveToLobby();
});

els.exitBtn.addEventListener('click', () => {
  if (!window.confirm('确定要离开房间吗？')) return;
  leaveToLobby();
});

function leaveToLobby() {
  socket.emit('room:leave');
  els.endOverlay.hidden = true;
  els.modalRoot.hidden = true;
  els.requestBanner.hidden = true;
  els.collapsedBoardBar.hidden = true;
  lastQuestionSeq = null;
  lastQuestionKey = null;
  lastIsDrawer = null;
  boardCollapsed = true;
  latestAnswer = '';
  answerBadge = false;
  clearTimeout(feedbackTimer);
  if (scene) scene.setMateBubble(null);
  resetLobbyPanel();
}

buildToolbar();
buildFeedbackPalette();
markToolButtons();

/* ===================== Socket 事件 ===================== */
let everConnected = false;

socket.on('connect', () => {
  myId = socket.id;
  if (everConnected) {
    session.lobby = null;
    lastQuestionSeq = null;
    lastQuestionKey = null;
    lastIsDrawer = null;
    els.endOverlay.hidden = true;
    resetLobbyPanel();
    boardCollapsed = true;
    latestAnswer = '';
    answerBadge = false;
    clearTimeout(feedbackTimer);
    if (scene) scene.setMateBubble(null);
    toast('连接已重新建立，请重新加入房间', 'gold');
  }
  everConnected = true;
});

socket.on('disconnect', () => {
  toast('网络连接断开，请刷新页面重试', 'bad');
});

socket.on('room:update', (state) => {
  if (state.status === 'lobby') {
    if (session.screen === 'game') {
      showScreen('lobby');
      els.endOverlay.hidden = true;
      els.modalRoot.hidden = true;
    }
    renderLobby(state);
  }
});

socket.on('game:state', (state) => {
  if (state.status === 'lobby') return;
  if (state.status === 'ended') {
    renderGame(state);
    return;
  }
  renderGame(state);
});

socket.on('game:started', () => {
  showScreen('game');
  ensureScene();
  toast('游戏开始！', 'gold');
});

socket.on('game:backToLobby', () => {
  showScreen('lobby');
  els.endOverlay.hidden = true;
  els.boardPanel.hidden = true;
  els.collapsedBoardBar.hidden = true;
  els.answerBar.hidden = true;
  els.modalRoot.hidden = true;
  els.requestBanner.hidden = true;
  lastQuestionSeq = null;
  lastQuestionKey = null;
  lastIsDrawer = null;
  boardCollapsed = true;
  latestAnswer = '';
  answerBadge = false;
  clearTimeout(feedbackTimer);
  if (scene) scene.setMateBubble(null);
  document.querySelectorAll('.tool[data-tool]').forEach((btn) => btn.classList.remove('active'));
});

socket.on('game:correct', (payload) => {
  const mine = session.game && payload.teamIndex === session.game.you.teamIndex;
  if (mine) {
    toast(`答对了！答案：${payload.answer}`, 'good');
    els.answerInput.value = '';
    latestAnswer = '';
    answerBadge = false;
    boardCollapsed = true;
    clearTimeout(feedbackTimer);
    if (scene) scene.setMateBubble(null);
  } else {
    toast(`${payload.teamName} 答对了：${payload.answer}`, 'gold');
  }
});

socket.on('game:skipped', (payload) => {
  const mine = session.game && payload.teamIndex === session.game.you.teamIndex;
  if (mine) {
    toast('已跳过本题', '');
    els.answerInput.value = '';
  }
});

socket.on('game:playerLeft', (payload) => {
  toast(`${payload.name} 离开了房间`, 'bad');
});

socket.on('answer:wrong', () => {
  toast('答案不对，再想想画板里的细节', 'bad');
});

socket.on('answer:shown', (payload = {}) => {
  latestAnswer = String(payload.text || '').slice(0, 24);
  if (!isDrawer) return;
  answerBadge = !boardCollapsed;
  refreshBoardPanels();
});

socket.on('answer:feedback', (payload = {}) => {
  if (isDrawer) return;
  const emoji = String(payload.emoji || '').slice(0, 8);
  if (!emoji || !scene) return;
  scene.setMateBubble({ type: 'emoji', emoji });
  toast(`比划人反馈：${emoji}`, 'gold');
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    if (scene) scene.setMateBubble(null);
  }, 4000);
});

socket.on('draw:stroke', (payload = {}) => {
  drawStrokeRemote(payload);
});

socket.on('draw:stamp', (payload = {}) => {
  drawStampLocal(payload.emoji, clamp01(payload.x), clamp01(payload.y), payload.size);
  if (scene) scene.refreshBoard();
});

socket.on('draw:clear', () => {
  if (!scene) return;
  scene.clearDrawCanvas();
  scene.refreshBoard();
});

socket.on('request:incoming', (payload) => {
  showRequestModal({
    id: payload.id,
    type: payload.type,
    fromName: payload.fromName,
    fromId: '',
    toId: socket.id
  });
});

socket.on('request:sent', (payload) => {
  toast(payload.type === 'skip' ? '已发送跳过请求，等待队友同意' : '已发送交换身份请求，等待队友同意', 'gold');
});

socket.on('request:resolved', (payload) => {
  hideRequestModal();
  if (payload.cancelled) {
    toast('队友的请求已取消', '');
    return;
  }
  if (payload.accepted) {
    toast(payload.type === 'skip' ? '队友已同意跳过本题' : '已同意交换身份，本题结束后交换', 'good');
  } else {
    toast(payload.type === 'skip' ? '队友拒绝了跳过请求' : '队友拒绝了交换身份请求', 'bad');
  }
});

socket.on('app:error', (payload) => {
  if (payload && payload.message) toast(payload.message, 'bad');
});

socket.on('game:over', () => {
  // 具体内容由随后的 game:state 渲染，此处仅提示
});
