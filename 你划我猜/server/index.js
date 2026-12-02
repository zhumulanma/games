const path = require('path');
const os = require('os');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const rawBank = require('./questions');

// 去重（同名题目保留首次出现的分类）
const seen = new Set();
const QUESTIONS = rawBank.filter((q) => {
  if (!q || !q.text || seen.has(q.text)) return false;
  seen.add(q.text);
  return true;
});

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 16;
const MIN_PLAYERS = 2;

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/vendor', express.static(path.join(__dirname, '..', 'node_modules', 'three', 'build')));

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
  const preferred =
    candidates.find((ip) => /^192\.168\./.test(ip)) ||
    candidates.find((ip) => /^10\./.test(ip)) ||
    candidates.find((ip) => /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip));
  return preferred || candidates[0] || null;
}

app.get('/api/server-info', (req, res) => {
  const lan = getLanIp();
  res.set('Cache-Control', 'no-store');
  res.json({
    port: Number(PORT) || 3000,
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
      width: 320,
      color: { dark: '#0b1521', light: '#ffffff' }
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

/** @type {Map<string, Room>} */
const rooms = new Map();

const PUNCT = /[\s\p{P}\p{S}]/gu;

function normalize(text) {
  return String(text || '').replace(PUNCT, '').toLowerCase();
}

function charCount(text) {
  return Array.from(String(text || '').replace(PUNCT, '')).length;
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
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i += 1) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? randomCode() : code;
}

function cleanName(name, fallback) {
  const value = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 12);
  return value || fallback;
}

function teamPlayers(room, index) {
  return room.players.filter((p) => p.teamIndex === index);
}

function drawerOf(room, index) {
  return teamPlayers(room, index).find((p) => p.role === 'drawer');
}

function guesserOf(room, index) {
  return teamPlayers(room, index).find((p) => p.role === 'guesser');
}

function reindexLobby(room) {
  room.players.forEach((player, index) => {
    player.teamIndex = Math.floor(index / 2);
    player.role = index % 2 === 0 ? 'drawer' : 'guesser';
  });
}

function drawQuestion(room, team) {
  if (room.pool.length === 0) room.pool = shuffle(QUESTIONS);

  let picked = room.pool.pop();
  let guard = 0;
  while (picked && team.question && picked.text === team.question.text && room.pool.length > 0 && guard < 60) {
    room.pool.unshift(picked);
    picked = room.pool.pop();
    guard += 1;
  }
  if (!picked) picked = QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];

  team.seq += 1;
  team.question = {
    text: picked.text,
    category: picked.category,
    chars: charCount(picked.text),
    seq: team.seq
  };
}

function swapRoles(room, team) {
  teamPlayers(room, team.index).forEach((player) => {
    player.role = player.role === 'drawer' ? 'guesser' : 'drawer';
  });
}

function nextQuestion(room, team) {
  if (team.swapPending) {
    swapRoles(room, team);
    team.swapPending = false;
  }
  team.pending = null;
  drawQuestion(room, team);
}

function clearPending(room, team) {
  if (!team.pending) return;
  const pending = team.pending;
  team.pending = null;
  emitToPlayers(room, [pending.fromId, pending.toId], 'request:resolved', {
    type: pending.type,
    accepted: false,
    cancelled: true
  });
}

function emitToPlayers(room, ids, event, payload) {
  ids.forEach((id) => {
    if (id) io.to(id).emit(event, payload);
  });
}

function buildState(room, socketId) {
  const me = room.players.find((p) => p.id === socketId);
  const myTeamIndex = me ? me.teamIndex : -1;
  const myRole = me ? me.role : null;

  const teams = room.teams.map((team) => {
    const players = teamPlayers(room, team.index);
    const drawer = drawerOf(room, team.index);
    const guesser = guesserOf(room, team.index);
    const isMine = team.index === myTeamIndex;
    const canSeeText = !isMine || myRole === 'drawer';
    return {
      index: team.index,
      name: `第${team.index + 1}队`,
      score: team.score,
      swapPending: team.swapPending,
      pending: team.pending
        ? {
            id: team.pending.id,
            type: team.pending.type,
            fromId: team.pending.fromId,
            fromName: team.pending.fromName,
            toId: team.pending.toId
          }
        : null,
      drawerName: drawer ? drawer.name : '',
      guesserName: guesser ? guesser.name : '',
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        online: p.online !== false
      })),
      question: team.question
        ? {
            seq: team.question.seq,
            category: team.question.category,
            chars: team.question.chars,
            text: canSeeText ? team.question.text : null
          }
        : null
    };
  });

  return {
    code: room.code,
    status: room.status,
    settings: room.settings,
    hostId: room.hostId,
    winner: room.winner,
    you: me
      ? { id: me.id, name: me.name, teamIndex: me.teamIndex, role: me.role }
      : null,
    teams
  };
}

function broadcastState(room) {
  room.players.forEach((player) => {
    io.to(player.id).emit('game:state', buildState(room, player.id));
  });
}

function broadcastLobby(room) {
  const state = {
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    settings: room.settings,
    maxPlayers: MAX_PLAYERS,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      teamIndex: p.teamIndex,
      isHost: p.id === room.hostId,
      online: p.online !== false
    })),
    canStart:
      room.players.length >= MIN_PLAYERS &&
      room.players.length % 2 === 0 &&
      room.players.length <= MAX_PLAYERS
  };
  io.to(room.code).emit('room:update', state);
}

function joinRoomChannel(socket, room) {
  socket.join(room.code);
}

function endGame(room, winnerIndex) {
  room.status = 'ended';
  room.winner = winnerIndex;
  room.teams.forEach((team) => {
    team.pending = null;
  });
  io.to(room.code).emit('game:over', {
    winner: winnerIndex,
    winnerName: `第${winnerIndex + 1}队`,
    teams: room.teams.map((team) => ({
      index: team.index,
      name: `第${team.index + 1}队`,
      score: team.score,
      players: teamPlayers(room, team.index).map((p) => p.name)
    }))
  });
  broadcastState(room);
}

function advanceAfterQuestion(room, team) {
  if (team.score >= room.settings.targetScore) {
    endGame(room, team.index);
    return;
  }
  nextQuestion(room, team);
  io.to(room.code).emit('game:question', { teamIndex: team.index });
  broadcastState(room);
}

io.on('connection', (socket) => {
  socket.data.roomCode = null;

  socket.on('room:create', (payload = {}, ack) => {
    try {
      if (socket.data.roomCode) {
        const old = rooms.get(socket.data.roomCode);
        if (old) leaveCurrentRoom(socket, old, true);
      }
      const code = randomCode();
      const name = cleanName(payload.name, '玩家1');
      const targetScore = Math.min(15, Math.max(3, Number(payload.targetScore) || 7));
      const room = {
        code,
        hostId: socket.id,
        settings: { targetScore, allowDraw: payload.allowDraw !== false },
        players: [{ id: socket.id, name, teamIndex: 0, role: 'drawer', online: true }],
        status: 'lobby',
        teamCount: 1,
        teams: [],
        pool: shuffle(QUESTIONS),
        winner: null
      };
      rooms.set(code, room);
      socket.data.roomCode = code;
      joinRoomChannel(socket, room);
      if (typeof ack === 'function') ack({ ok: true, code, playerId: socket.id });
      broadcastLobby(room);
    } catch (error) {
      if (typeof ack === 'function') ack({ ok: false, error: '创建房间失败' });
    }
  });

  socket.on('room:join', (payload = {}, ack) => {
    const code = String(payload.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      if (typeof ack === 'function') ack({ ok: false, error: '房间不存在' });
      return;
    }
    if (room.status !== 'lobby') {
      if (typeof ack === 'function') ack({ ok: false, error: '游戏已开始，无法加入' });
      return;
    }
    if (room.players.length >= MAX_PLAYERS) {
      if (typeof ack === 'function') ack({ ok: false, error: '房间已满（最多16人）' });
      return;
    }
    if (socket.data.roomCode) {
      const old = rooms.get(socket.data.roomCode);
      if (old) leaveCurrentRoom(socket, old, true);
    }
    const name = cleanName(payload.name, `玩家${room.players.length + 1}`);
    room.players.push({ id: socket.id, name, teamIndex: 0, role: 'drawer', online: true });
    reindexLobby(room);
    socket.data.roomCode = code;
    joinRoomChannel(socket, room);
    if (typeof ack === 'function') ack({ ok: true, code, playerId: socket.id });
    broadcastLobby(room);
  });

  socket.on('room:start', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    if (room.hostId !== socket.id) return sendError(socket, '只有房主可以开始游戏');
    if (room.status !== 'lobby') return;
    const count = room.players.length;
    if (count < MIN_PLAYERS || count % 2 !== 0 || count > MAX_PLAYERS) {
      return sendError(socket, '人数必须为偶数（至少2人）才能开始');
    }

    reindexLobby(room);
    room.teams = [];
    const teamCount = count / 2;
    for (let i = 0; i < teamCount; i += 1) {
      const team = {
        index: i,
        score: 0,
        question: null,
        pending: null,
        swapPending: false,
        seq: 0
      };
      drawQuestion(room, team);
      room.teams.push(team);
    }
    room.status = 'playing';
    room.winner = null;
    room.teamCount = teamCount;
    io.to(room.code).emit('game:started');
    broadcastState(room);
  });

  socket.on('room:reset', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;
    room.players = room.players.filter((p) => p.online !== false);
    room.status = 'lobby';
    room.winner = null;
    room.teams = [];
    room.pool = shuffle(QUESTIONS);
    reindexLobby(room);
    io.to(room.code).emit('game:backToLobby');
    broadcastLobby(room);
  });

  socket.on('draw:stroke', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing') return;
    const me = room.players.find((p) => p.id === socket.id);
    if (!me || me.role !== 'drawer') return;
    if (room.settings.allowDraw === false) return;
    const team = room.teams[me.teamIndex];
    if (!team || !team.question) return;
    const partner = teamPlayers(room, me.teamIndex).find((p) => p.id !== socket.id);
    if (!partner || partner.online === false) return;

    const points = Array.isArray(payload.points)
      ? payload.points.slice(0, 600).map((pt) => ({
          x: clamp01(pt.x),
          y: clamp01(pt.y)
        }))
      : [];
    if (points.length === 0) return;

    io.to(partner.id).emit('draw:stroke', {
      mode: payload.mode === 'erase' ? 'erase' : 'draw',
      color: typeof payload.color === 'string' ? payload.color.slice(0, 24) : '#222222',
      width: Math.min(60, Math.max(1, Number(payload.width) || 8)),
      points
    });
  });

  socket.on('draw:stamp', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing') return;
    const me = room.players.find((p) => p.id === socket.id);
    if (!me || me.role !== 'drawer') return;
    const team = room.teams[me.teamIndex];
    if (!team || !team.question) return;
    const partner = teamPlayers(room, me.teamIndex).find((p) => p.id !== socket.id);
    if (!partner || partner.online === false) return;
    const emoji = String(payload.emoji || '').slice(0, 8);
    if (!emoji) return;
    io.to(partner.id).emit('draw:stamp', {
      emoji,
      x: clamp01(payload.x),
      y: clamp01(payload.y),
      size: Math.min(0.4, Math.max(0.04, Number(payload.size) || 0.12))
    });
  });

  socket.on('draw:clear', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    const me = room.players.find((p) => p.id === socket.id);
    if (!me || me.role !== 'drawer') return;
    const partner = teamPlayers(room, me.teamIndex).find((p) => p.id !== socket.id);
    if (partner) io.to(partner.id).emit('draw:clear', {});
  });

  socket.on('answer:submit', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing') return;
    const me = room.players.find((p) => p.id === socket.id);
    if (!me || me.role !== 'guesser') return;
    const team = room.teams[me.teamIndex];
    if (!team || !team.question) return;
    const answer = normalize(payload.text);
    if (!answer) return;

    if (answer === normalize(team.question.text)) {
      team.score += 1;
      team.pending = null;
      io.to(room.code).emit('game:correct', {
        teamIndex: team.index,
        teamName: `第${team.index + 1}队`,
        answer: team.question.text,
        score: team.score
      });
      if (team.score >= room.settings.targetScore) {
        endGame(room, team.index);
      } else {
        nextQuestion(room, team);
        io.to(room.code).emit('game:question', { teamIndex: team.index });
        broadcastState(room);
      }
    } else {
      socket.emit('answer:wrong', { text: payload.text });
      const partner = teamPlayers(room, me.teamIndex).find((p) => p.id !== socket.id);
      if (partner && partner.online !== false) {
        io.to(partner.id).emit('answer:shown', {
          text: String(payload.text || '').slice(0, 24)
        });
      }
    }
  });

  socket.on('answer:feedback', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing') return;
    const me = room.players.find((p) => p.id === socket.id);
    if (!me || me.role !== 'drawer') return;
    const team = room.teams[me.teamIndex];
    if (!team || !team.question) return;
    const partner = teamPlayers(room, me.teamIndex).find((p) => p.id !== socket.id);
    if (!partner || partner.online === false) return;
    const emoji = String(payload.emoji || '').slice(0, 8);
    if (!emoji) return;
    io.to(partner.id).emit('answer:feedback', { emoji });
  });

  socket.on('game:request', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing') return;
    const me = room.players.find((p) => p.id === socket.id);
    if (!me) return;
    const team = room.teams[me.teamIndex];
    if (!team || !team.question) return;
    if (team.pending) return sendError(socket, '已有待处理的请求');
    const type = payload.type === 'swap' ? 'swap' : 'skip';
    if (type === 'swap' && team.swapPending) return sendError(socket, '已约定本题结束后交换身份');
    const partner = teamPlayers(room, me.teamIndex).find((p) => p.id !== socket.id);
    if (!partner || partner.online === false) return sendError(socket, '队友已离线');

    const pending = {
      id: `${socket.id}-${Date.now()}`,
      type,
      fromId: socket.id,
      fromName: me.name,
      toId: partner.id
    };
    team.pending = pending;
    io.to(partner.id).emit('request:incoming', {
      id: pending.id,
      type,
      fromName: me.name
    });
    socket.emit('request:sent', { type });
    broadcastState(room);
  });

  socket.on('game:respond', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing') return;
    const me = room.players.find((p) => p.id === socket.id);
    if (!me) return;
    const team = room.teams[me.teamIndex];
    if (!team || !team.pending) return;
    const pending = team.pending;
    if (pending.toId !== socket.id) return;

    team.pending = null;
    if (!payload.accept) {
      emitToPlayers(room, [pending.fromId, pending.toId], 'request:resolved', {
        type: pending.type,
        accepted: false
      });
      broadcastState(room);
      return;
    }

    emitToPlayers(room, [pending.fromId, pending.toId], 'request:resolved', {
      type: pending.type,
      accepted: true
    });
    if (pending.type === 'skip') {
      io.to(room.code).emit('game:skipped', { teamIndex: team.index });
      advanceAfterQuestion(room, team);
    } else {
      team.swapPending = true;
      broadcastState(room);
    }
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    socket.data.roomCode = null;
    leaveCurrentRoom(socket, room, false);
  });

  socket.on('room:leave', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    socket.data.roomCode = null;
    leaveCurrentRoom(socket, room, true);
  });

  socket.on('room:update_settings', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') return;
    if (payload.targetScore != null) {
      room.settings.targetScore = Math.min(15, Math.max(3, Number(payload.targetScore) || 7));
    }
    if (typeof payload.allowDraw === 'boolean') {
      room.settings.allowDraw = payload.allowDraw;
    }
    broadcastLobby(room);
  });
});

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function sendError(socket, message) {
  socket.emit('app:error', { message });
}

function leaveCurrentRoom(socket, room, notify) {
  socket.leave(room.code);
  const player = room.players.find((p) => p.id === socket.id);
  if (player) {
    player.online = false;
    if (room.status === 'lobby') {
      room.players = room.players.filter((p) => p.id !== socket.id);
      reindexLobby(room);
    }
    if (room.players.filter((p) => p.online !== false).length === 0) {
      rooms.delete(room.code);
      return;
    }
    if (room.hostId === socket.id) {
      const nextHost = room.players.find((p) => p.online !== false);
      if (nextHost) room.hostId = nextHost.id;
    }
  }
  if (room.status === 'lobby') {
    broadcastLobby(room);
  } else if (room.status === 'playing') {
    room.teams.forEach((team) => {
      if (team.pending && (team.pending.fromId === socket.id || team.pending.toId === socket.id)) {
        clearPending(room, team);
      }
    });
    io.to(room.code).emit('game:playerLeft', { name: player ? player.name : '玩家' });
    broadcastState(room);
  }
  if (notify) socket.emit('room:left');
}

server.listen(PORT, () => {
  console.log(`你划我猜 3D 服务已启动: http://localhost:${PORT}`);
});
