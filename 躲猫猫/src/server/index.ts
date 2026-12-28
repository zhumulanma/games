/** 躲猫猫 - 局域网游戏服务器 */

import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { networkInterfaces } from 'os';
import RAPIER from '@dimforge/rapier3d-compat';
import { GameRoom } from './room';
import type { JoinMessage, InputMessage } from '../shared/protocol';

const PORT = 8787;
const rooms = new Map<string, GameRoom>();

/** 获取局域网 IP 地址：排除 Tailscale 等虚拟网卡，优先 Wi-Fi 私网地址 */
function getLocalIP(): string {
  const nets = networkInterfaces();
  const virtualNic = /tailscale|tun|tap|vethernet|loopback|docker|vmware|vbox|virtual|hyper-v|wsl|zerotier/i;
  const candidates: { name: string; address: string; score: number }[] = [];

  for (const name of Object.keys(nets)) {
    if (virtualNic.test(name)) continue;
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal || net.address.startsWith('169.254.')) continue;
      let score = 0;
      if (/wlan|wi-?fi|无线/i.test(name)) score += 20;
      if (net.address.startsWith('192.168.')) score += 10;
      else if (net.address.startsWith('10.')) score += 6;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(net.address)) score += 5;
      else if (net.address.startsWith('100.')) score -= 10; // Tailscale 等 CGNAT 网段
      candidates.push({ name, address: net.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address ?? 'localhost';
}

/** 生成房间码 */
function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

async function main() {
  // 初始化 Rapier（服务端需要）
  await RAPIER.init();
  console.log('✓ Rapier 物理引擎初始化完成');

  const app = express();
  const server = createServer(app);
  const wss = new WebSocketServer({ server });

  // 开发客户端位于 5173 端口，允许同局域网设备跨端口访问 API。
  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (_req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // 静态文件服务（生产模式托管 dist/）
  app.use(express.static('dist'));

  // 开发模式：返回提示页面
  app.get('/', (_req, res) => {
    res.send(`
      <!DOCTYPE html>
      <html lang="zh-CN">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>躲猫猫 · 服务端</title>
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif;
            background: #1a1a20;
            color: #fff;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            height: 100vh;
            margin: 0;
            padding: 20px;
          }
          h1 { font-size: 24px; margin-bottom: 10px; }
          .info { 
            background: rgba(255,255,255,0.06); 
            padding: 20px 30px; 
            border-radius: 12px;
            margin: 20px 0;
            font-size: 14px;
            line-height: 1.8;
          }
          .code { 
            font-size: 36px; 
            font-weight: bold; 
            letter-spacing: 0.2em;
            color: #ffd700;
            margin: 20px 0;
          }
          .url {
            background: rgba(255,255,255,0.1);
            padding: 10px 20px;
            border-radius: 8px;
            font-family: monospace;
            font-size: 18px;
            margin: 10px 0;
          }
          .rooms { margin-top: 20px; }
          .room-item {
            background: rgba(255,255,255,0.04);
            padding: 10px;
            margin: 5px 0;
            border-radius: 6px;
            font-size: 12px;
          }
        </style>
      </head>
      <body>
        <h1>🧶 躲猫猫 · 毛线球</h1>
        <div class="info">
          <div>服务端已启动</div>
          <div>局域网地址：<strong>${getLocalIP()}:${PORT}</strong></div>
          <div>玩家数量：${rooms.size > 0 ? [...rooms.values()].reduce((a, r) => a + r.clients.length, 0) : 0}</div>
        </div>
        <div class="url">http://${getLocalIP()}:5173</div>
        <div style="font-size:12px;opacity:0.6;margin-top:10px;">
          请使用上方地址访问游戏（Vite 开发服务器）
        </div>
        ${rooms.size > 0 ? `
          <div class="rooms">
            <div style="font-size:14px;margin-bottom:10px;">活跃房间：</div>
            ${[...rooms.values()].map(r => `
              <div class="room-item">
                房间码 ${r.code} · ${r.clients.length} 名玩家
              </div>
            `).join('')}
          </div>
        ` : ''}
      </body>
      </html>
    `);
  });

  // 创建房间 API
  app.post('/api/room/create', express.json(), (_req, res) => {
    const code = generateRoomCode();
    const room = new GameRoom(code);
    room.start();
    rooms.set(code, room);

    console.log(`✓ 创建房间 ${code}`);

    res.json({ code, players: 0, lanIp: getLocalIP() });
  });

  // 查询房间 API
  app.get('/api/room/:code', (req, res) => {
    const room = rooms.get(req.params.code.toUpperCase());
    if (!room) {
      res.status(404).json({ error: '房间不存在' });
      return;
    }
    res.json({
      code: room.code,
      players: room.clients.length,
    });
  });

  // WebSocket 连接处理
  wss.on('connection', (ws: WebSocket, _req) => {
    console.log('新连接:', _req.socket.remoteAddress);

    let roomCode: string | null = null;
    let playerId: number | null = null;

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());

        if (msg.type === 'join') {
          const joinMsg = msg as JoinMessage;
          roomCode = joinMsg.roomCode.toUpperCase();
          let room = rooms.get(roomCode);

          if (!room) {
            ws.send(JSON.stringify({
              type: 'error',
              message: '房间不存在',
            }));
            return;
          }

          if (!room.canJoin) {
            ws.send(JSON.stringify({
              type: 'error',
              message: room.clients.length >= 6 ? '房间已满' : '本局已经开始',
            }));
            return;
          }

          try {
            playerId = room.addClient(ws, joinMsg.playerName);
          } catch (err) {
            ws.send(JSON.stringify({
              type: 'error',
              message: err instanceof Error ? err.message : '加入失败',
            }));
            return;
          }
          console.log(`✓ 玩家 ${joinMsg.playerName} (${playerId}) 加入房间 ${roomCode}`);
          ws.send(JSON.stringify(room.getWelcome(playerId)));
        }

        if (msg.type === 'start' && roomCode && playerId !== null) {
          rooms.get(roomCode)?.startMatch(playerId);
        }

        if (msg.type === 'input' && roomCode && playerId !== null) {
          const room = rooms.get(roomCode);
          if (room) {
            room.handleInput(playerId, msg as InputMessage);
          }
        }
      } catch (err) {
        console.error('消息解析失败:', err);
      }
    });

    ws.on('close', () => {
      if (roomCode && playerId !== null) {
        const room = rooms.get(roomCode);
        if (room) {
          room.removeClient(playerId);
          console.log(`✗ 玩家 ${playerId} 离开房间 ${roomCode}`);

          // 空房间自动关闭
          if (room.isEmpty) {
            room.stop();
            rooms.delete(roomCode);
            console.log(`✗ 房间 ${roomCode} 已关闭`);
          }
        }
      }
    });

    ws.on('error', (err) => {
      console.error('WebSocket 错误:', err);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIP();
    console.log('\n========================================');
    console.log('  躲猫猫 · 毛线球 - 局域网服务器');
    console.log('========================================');
    console.log(`  本机访问:   http://localhost:${PORT}`);
    console.log(`  局域网访问: http://${ip}:${PORT}`);
    console.log(`  游戏客户端: http://${ip}:5173`);
    console.log('========================================\n');
  });
}

main().catch((err) => {
  console.error('服务器启动失败:', err);
  process.exit(1);
});
