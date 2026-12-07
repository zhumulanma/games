'use strict';

const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3100;
const MAX_PLAYERS = 8;
const ROUND_SIZES = [3, 4, 5, 6];
const MAX_ROUNDS = ROUND_SIZES.length;
const ROUND_CLEAR_DELAY = 2800;
const ITEM_IDS = ['cola', 'lemon', 'soda', 'grape', 'peach', 'lime'];
const PLAYER_COLORS = ['#ff6b6b', '#4ecdc4', '#ffd166', '#a78bfa', '#5eead4', '#f9a8d4', '#93c5fd', '#fbbf24'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/join/:code', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

function getLanIp() {
  const candidates = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    if (/vEthernet|VMware|VirtualBox|WSL|Loopback|Hyper-V/i.test(name)) continue;
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) candidates.push(net.address);
    }
  }
  return (
    candidates.find((ip) => /^192\.168\./.test(ip)) ||
    candidates.find((ip) => /^10\./.test(ip)) ||
    candidates.find((ip) => /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) ||
    candidates[0] ||
    null
  );
}

app.get('/api/server-info', (req, res) => {
  const lan = getLanIp();
  res.set('Cache-Control', 'no-store');
  res.json({
    port: PORT,
    lanUrl: lan ? `http://${lan}:${PORT}` : null
  });
});

app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '');
  if (!text || text.length > 500) {
    res.status(400).send('bad request');
    return;
  }
  try {
    const png = await QRCode.toBuffer(text, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 360,
      color: { dark: '#0b1220', light: '#ffffff' }
    });
    res.type('png').set('Cache-Control', 'public, max-age=3600').send(png);
  } catch (err) {
    res.status(500).send('qr error');
  }
});

const server = http.createServer(app);
const io = new Server(server, {
  pingTimeout: 60000,
  pingInterval: 25000
});

/** @type {Map<string, object>} */
const rooms = new Map();

function uid() {
  return crypto.randomBytes(6).toString('hex');
}

function shuffle(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function randomCode() {
  let code = '';
  do {
    code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function uniqueName(room, raw) {
  const base = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 12) || '玩家';
  const used = new Set([...room.players.values()].map((p) => p.name));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base}${i}`)) i += 1;
  return `${base}${i}`;
}

function addPlayer(room, name) {
  const player = {
    id: uid(),
    token: uid() + uid(),
    name: uniqueName(room, name),
    color: PLAYER_COLORS[room.players.size % PLAYER_COLORS.length],
    socketId: null,
    connected: true,
    round: 1,
    attempts: 0,
    lastFeedback: null,
    stack: [],
    clearedRound: null,
    finished: false,
    finishMs: null,
    advanceTimer: null
  };
  room.players.set(player.id, player);
  return player;
}

function createRoom(hostName) {
  const room = {
    code: randomCode(),
    hostId: null,
    players: new Map(),
    phase: 'lobby',
    gameId: 0,
    startedAt: 0,
    finishedAt: 0,
    championId: null,
    itemSets: [],
    secrets: [],
    lastActive: Date.now(),
    broadcastTimer: null
  };
  const host = addPlayer(room, hostName);
  room.hostId = host.id;
  rooms.set(room.code, room);
  return { room, host };
}

function roomState(room) {
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    serverNow: Date.now(),
    startedAt: room.startedAt,
    finishedAt: room.finishedAt,
    championId: room.championId,
    maxRounds: MAX_ROUNDS,
    roundSizes: ROUND_SIZES,
    players: [...room.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      connected: p.connected,
      round: p.round,
      attempts: p.attempts,
      lastFeedback: p.lastFeedback,
      stack: p.stack.slice(),
      clearedRound: p.clearedRound,
      finished: p.finished,
      finishMs: p.finishMs
    }))
  };
}

function broadcastNow(room) {
  if (!rooms.has(room.code)) return;
  room.lastActive = Date.now();
  room.broadcastTimer = null;
  io.to(room.code).emit('room:state', roomState(room));
}

function scheduleBroadcast(room) {
  if (room.broadcastTimer) return;
  room.broadcastTimer = setTimeout(() => broadcastNow(room), 130);
}

function emitRound(room, player) {
  const socket = player.socketId && io.sockets.sockets.get(player.socketId);
  if (!socket) return;
  const idx = player.round - 1;
  if (idx < 0 || idx >= MAX_ROUNDS) return;
  socket.emit('game:round', {
    round: player.round,
    n: ROUND_SIZES[idx],
    maxRounds: MAX_ROUNDS,
    itemSet: room.itemSets[idx].slice(),
    stack: player.stack.slice(),
    attempts: player.attempts,
    lastFeedback: player.lastFeedback
  });
}

function startGame(room) {
  room.gameId += 1;
  room.phase = 'playing';
  room.startedAt = Date.now();
  room.finishedAt = 0;
  room.championId = null;
  room.itemSets = [];
  room.secrets = [];
  for (const n of ROUND_SIZES) {
    const set = shuffle(ITEM_IDS).slice(0, n);
    room.itemSets.push(set);
    room.secrets.push(shuffle(set));
  }
  for (const player of room.players.values()) {
    if (player.advanceTimer) clearTimeout(player.advanceTimer);
    player.advanceTimer = null;
    player.round = 1;
    player.attempts = 0;
    player.lastFeedback = null;
    player.stack = [];
    player.clearedRound = null;
    player.finished = false;
    player.finishMs = null;
  }
  broadcastNow(room);
  for (const player of room.players.values()) emitRound(room, player);
}

function scheduleAdvance(room, player) {
  if (player.advanceTimer) clearTimeout(player.advanceTimer);
  const gameId = room.gameId;
  player.advanceTimer = setTimeout(() => {
    player.advanceTimer = null;
    if (!rooms.has(room.code) || room.gameId !== gameId || room.phase !== 'playing') return;
    if (player.finished || player.clearedRound !== player.round) return;
    if (player.round >= MAX_ROUNDS) return;
    player.round += 1;
    player.attempts = 0;
    player.lastFeedback = null;
    player.stack = [];
    player.clearedRound = null;
    emitRound(room, player);
    broadcastNow(room);
  }, ROUND_CLEAR_DELAY);
}

function forceAdvanceIfCleared(room, player) {
  if (player.clearedRound === player.round && !player.finished && player.round < MAX_ROUNDS) {
    if (player.advanceTimer) {
      clearTimeout(player.advanceTimer);
      player.advanceTimer = null;
    }
    player.round += 1;
    player.attempts = 0;
    player.lastFeedback = null;
    player.stack = [];
    player.clearedRound = null;
  }
}

function validateGuess(room, player, items) {
  const idx = player.round - 1;
  const n = ROUND_SIZES[idx];
  if (!Array.isArray(items) || items.length !== n) return `需要放置全部 ${n} 罐汽水`;
  const allowed = new Set(room.itemSets[idx]);
  const used = new Set();
  for (const id of items) {
    if (typeof id !== 'string' || !allowed.has(id) || used.has(id)) return '汽水罐组合不合法';
    used.add(id);
  }
  return null;
}

function removePlayer(room, player) {
  room.players.delete(player.id);
  if (player.advanceTimer) {
    clearTimeout(player.advanceTimer);
    player.advanceTimer = null;
  }
  if (room.hostId === player.id) {
    const next =
      [...room.players.values()].find((p) => p.connected) ||
      [...room.players.values()][0] ||
      null;
    room.hostId = next ? next.id : null;
  }
  if (room.players.size === 0) {
    if (room.broadcastTimer) clearTimeout(room.broadcastTimer);
    rooms.delete(room.code);
    return;
  }
  broadcastNow(room);
}

function ctxOf(socket) {
  const code = socket.data && socket.data.code;
  if (!code) return null;
  const room = rooms.get(code);
  if (!room) return null;
  const player = room.players.get(socket.data.playerId);
  if (!player || player.socketId !== socket.id) return null;
  return { room, player };
}

function bindSocket(socket, room, player) {
  player.socketId = socket.id;
  player.connected = true;
  socket.data.code = room.code;
  socket.data.playerId = player.id;
  socket.join(room.code);
}

function safeReply(cb) {
  return typeof cb === 'function' ? cb : () => {};
}

io.on('connection', (socket) => {
  socket.data = socket.data || {};

  socket.on('room:create', (payload, cb) => {
    const reply = safeReply(cb);
    const { room, host } = createRoom(payload && payload.name);
    bindSocket(socket, room, host);
    reply({
      ok: true,
      code: room.code,
      playerId: host.id,
      token: host.token,
      host: true,
      state: roomState(room)
    });
    broadcastNow(room);
  });

  socket.on('room:join', (payload, cb) => {
    const reply = safeReply(cb);
    const code = String((payload && payload.code) || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      reply({ ok: false, error: '房间不存在，请检查房间码' });
      return;
    }
    if (room.phase !== 'lobby') {
      reply({ ok: false, error: '本局游戏已经开始，无法中途加入' });
      return;
    }
    const connectedCount = [...room.players.values()].filter((p) => p.connected).length;
    if (connectedCount >= MAX_PLAYERS) {
      reply({ ok: false, error: '房间已满（最多 8 人）' });
      return;
    }
    const player = addPlayer(room, payload && payload.name);
    bindSocket(socket, room, player);
    reply({
      ok: true,
      code: room.code,
      playerId: player.id,
      token: player.token,
      host: false,
      state: roomState(room)
    });
    broadcastNow(room);
  });

  socket.on('room:rejoin', (payload, cb) => {
    const reply = safeReply(cb);
    const code = String((payload && payload.code) || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      reply({ ok: false, error: '房间已关闭' });
      return;
    }
    const player = room.players.get(payload && payload.playerId);
    if (!player || player.token !== (payload && payload.token)) {
      reply({ ok: false, error: '身份校验失败' });
      return;
    }
    if (player.socketId && player.socketId !== socket.id) {
      const old = io.sockets.sockets.get(player.socketId);
      if (old) {
        old.data = {};
        old.leave(room.code);
      }
    }
    forceAdvanceIfCleared(room, player);
    bindSocket(socket, room, player);
    reply({
      ok: true,
      code: room.code,
      playerId: player.id,
      token: player.token,
      host: player.id === room.hostId,
      state: roomState(room)
    });
    if (room.phase === 'playing' && !player.finished) emitRound(room, player);
    broadcastNow(room);
  });

  socket.on('game:start', (payload, cb) => {
    const reply = safeReply(cb);
    const ctx = ctxOf(socket);
    if (!ctx) {
      reply({ ok: false, error: '房间不存在' });
      return;
    }
    const { room, player } = ctx;
    if (room.hostId !== player.id) {
      reply({ ok: false, error: '只有房主可以开始游戏' });
      return;
    }
    if (room.phase !== 'lobby') {
      reply({ ok: false, error: '游戏已经开始' });
      return;
    }
    startGame(room);
    reply({ ok: true });
  });

  socket.on('game:submit', (payload, cb) => {
    const reply = safeReply(cb);
    const ctx = ctxOf(socket);
    if (!ctx) {
      reply({ ok: false, error: '房间不存在' });
      return;
    }
    const { room, player } = ctx;
    if (room.phase !== 'playing') {
      reply({ ok: false, error: '游戏未在进行中' });
      return;
    }
    if (player.finished) {
      reply({ ok: false, error: '你已经完成全部回合' });
      return;
    }
    if (player.clearedRound === player.round) {
      reply({ ok: false, error: '本回合已经通过，正在准备下一回合' });
      return;
    }
    const items = payload && payload.items;
    const error = validateGuess(room, player, items);
    if (error) {
      reply({ ok: false, error });
      return;
    }
    const idx = player.round - 1;
    const secret = room.secrets[idx];
    let correct = 0;
    for (let i = 0; i < secret.length; i += 1) {
      if (items[i] === secret[i]) correct += 1;
    }
    const total = secret.length;
    player.attempts += 1;
    player.lastFeedback = correct;
    player.stack = items.slice();

    if (correct !== total) {
      reply({
        ok: true,
        cleared: false,
        final: false,
        correct,
        total,
        attempts: player.attempts
      });
      broadcastNow(room);
      return;
    }

    player.clearedRound = player.round;
    const isFinal = player.round === MAX_ROUNDS;
    if (isFinal) {
      player.finished = true;
      player.finishMs = Date.now() - room.startedAt;
      if (!room.championId) {
        room.championId = player.id;
        room.phase = 'finished';
        room.finishedAt = Date.now();
      }
      reply({
        ok: true,
        cleared: true,
        final: true,
        correct,
        total,
        attempts: player.attempts,
        finishMs: player.finishMs,
        secret: secret.slice()
      });
      broadcastNow(room);
      return;
    }

    reply({
      ok: true,
      cleared: true,
      final: false,
      correct,
      total,
      attempts: player.attempts,
      secret: secret.slice()
    });
    broadcastNow(room);
    scheduleAdvance(room, player);
  });

  socket.on('game:sync', (payload, cb) => {
    const reply = safeReply(cb);
    const ctx = ctxOf(socket);
    if (!ctx) {
      reply({ ok: false });
      return;
    }
    const { room, player } = ctx;
    if (room.phase !== 'playing' || player.finished || player.clearedRound === player.round) {
      reply({ ok: false });
      return;
    }
    const idx = player.round - 1;
    const allowed = room.itemSets[idx];
    if (allowed && Array.isArray(payload && payload.stack)) {
      const clean = [];
      const seen = new Set();
      for (const id of payload.stack) {
        if (allowed.includes(id) && !seen.has(id)) {
          seen.add(id);
          clean.push(id);
        }
      }
      player.stack = clean.slice(0, ROUND_SIZES[idx]);
    }
    scheduleBroadcast(room);
    reply({ ok: true });
  });

  socket.on('room:restart', (payload, cb) => {
    const reply = safeReply(cb);
    const ctx = ctxOf(socket);
    if (!ctx) {
      reply({ ok: false, error: '房间不存在' });
      return;
    }
    const { room, player } = ctx;
    if (room.hostId !== player.id) {
      reply({ ok: false, error: '只有房主可以再来一局' });
      return;
    }
    if (room.phase !== 'finished') {
      reply({ ok: false, error: '当前无法开始新一局' });
      return;
    }
    startGame(room);
    reply({ ok: true });
  });

  socket.on('room:leave', () => {
    const ctx = ctxOf(socket);
    if (!ctx) return;
    const { room, player } = ctx;
    socket.leave(room.code);
    socket.data = {};
    removePlayer(room, player);
  });

  socket.on('disconnect', () => {
    const ctx = ctxOf(socket);
    if (!ctx) return;
    const { room, player } = ctx;
    player.connected = false;
    if (room.hostId === player.id) {
      const next = [...room.players.values()].find((p) => p.connected);
      if (next) room.hostId = next.id;
    }
    broadcastNow(room);
    if (room.phase === 'lobby') {
      const code = room.code;
      const playerId = player.id;
      setTimeout(() => {
        const targetRoom = rooms.get(code);
        if (!targetRoom || targetRoom.phase !== 'lobby') return;
        const targetPlayer = targetRoom.players.get(playerId);
        if (targetPlayer && !targetPlayer.connected) {
          removePlayer(targetRoom, targetPlayer);
        }
      }, 25000);
    }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const connected = [...room.players.values()].some((p) => p.connected);
    if (!connected && now - room.lastActive > 20 * 60 * 1000) {
      if (room.broadcastTimer) clearTimeout(room.broadcastTimer);
      rooms.delete(code);
    }
  }
}, 60 * 1000);

server.listen(PORT, '0.0.0.0', () => {
  const lan = getLanIp();
  console.log('你猜猜猜 服务已启动');
  console.log(`  本机: http://localhost:${PORT}`);
  if (lan) console.log(`  局域网: http://${lan}:${PORT}`);
});
