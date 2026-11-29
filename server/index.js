import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Server } from 'socket.io';
import { Room } from './room.js';
import { NET, MATCH } from '../shared/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = process.env.PORT || 3000;

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.path.startsWith('/vendor') || req.path.startsWith('/shared') || req.path.startsWith('/js') || req.path.startsWith('/css')) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }
  next();
});
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'], maxAge: 0 }));
app.use('/shared', express.static(path.join(ROOT, 'shared'), { maxAge: 0 }));
// exposed so the client can host an offline match in-page (static/Pages build parity)
app.use('/sim', express.static(path.join(ROOT, 'server'), { maxAge: 0 }));
app.get('/healthz', (req, res) => res.json({ ok: true, rooms: rooms.size, humans: totalHumans(), uptime: Math.round(process.uptime()) }));

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: true, credentials: false },
  pingInterval: 10000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e6,
  transports: ['websocket', 'polling'],
});

// ---------------------------------------------------------------------------
// Lobby / room orchestration
// ---------------------------------------------------------------------------
const rooms = new Map();
const pendingEmpty = new Set();

function totalHumans() {
  let n = 0;
  for (const r of rooms.values()) n += r.humans.length;
  return n;
}

function createRoom() {
  const room = new Room(io, manager);
  rooms.set(room.id, room);
  return room;
}

function findRoomFor() {
  const candidates = [...rooms.values()]
    .filter((r) => !r.closed && r.humans.length < NET.maxPlayers)
    .sort((a, b) => b.humans.length - a.humans.length || a.createdAt - b.createdAt);
  const withHumans = candidates.find((r) => r.humans.length > 0);
  return withHumans || candidates[candidates.length - 1] || createRoom();
}

const manager = {
  pendingEmpty,
  createRoom,
};

function sanitizeName(raw) {
  const name = String(raw || '').replace(/[<>&"']/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return name || 'RECRUIT-' + Math.floor(1000 + Math.random() * 9000);
}

function broadcastStatus() {
  io.emit('status', {
    online: totalHumans(),
    lobbies: Math.max(1, [...rooms.values()].filter((r) => !r.closed).length),
    capacity: NET.maxPlayers,
    target: MATCH.targetKills,
  });
}

// ---------------------------------------------------------------------------
// Socket handling
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
  socket.data.roomId = null;
  socket.data.chatAt = 0;
  socket.emit('status', {
    online: totalHumans(),
    lobbies: Math.max(1, rooms.size),
    capacity: NET.maxPlayers,
    target: MATCH.targetKills,
  });

  socket.on('join', (payload = {}, ack) => {
    if (socket.data.roomId) {
      const existing = rooms.get(socket.data.roomId);
      if (existing) {
        if (typeof ack === 'function') ack({ ok: true, roomId: existing.id });
        return;
      }
      socket.data.roomId = null;
    }
    try {
      const name = sanitizeName(payload.name);
      const primary = ['vx9', 'k7', 'sg12'].includes(payload.primary) ? payload.primary : 'vx9';
      const room = findRoomFor();
      const player = room.addHuman(socket, name, primary);
      if (typeof ack === 'function') {
        ack({ ok: true, roomId: room.id, selfId: player.id, players: room.players.size });
      }
      broadcastStatus();
    } catch (err) {
      console.error('join failed', err);
      if (typeof ack === 'function') ack({ ok: false, error: 'join-failed' });
    }
  });

  socket.on('input', (msg) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    room.onInput(room.players.get(socket.id), msg);
  });

  socket.on('shoot', (msg) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    room.onShoot(room.players.get(socket.id), msg);
  });

  socket.on('reload', () => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    room.onReload(room.players.get(socket.id));
  });

  socket.on('switch', (msg) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    room.onSwitch(room.players.get(socket.id), msg);
  });

  socket.on('chat', (msg) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p) return;
    const now = Date.now();
    if (now - socket.data.chatAt < 700) return;
    socket.data.chatAt = now;
    const text = String(msg?.text || '').slice(0, 120);
    if (text.trim()) room.broadcastChat(p, text, 'chat');
  });

  socket.on('leave', () => {
    const room = rooms.get(socket.data.roomId);
    if (room) {
      room.removeHuman(socket.id);
      socket.leave(room.id);
    }
    socket.data.roomId = null;
    broadcastStatus();
  });

  socket.on('ping', (msg, ack) => {
    if (typeof ack === 'function') ack({ t: msg?.t ?? 0, s: Date.now() });
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.roomId);
    if (room) room.removeHuman(socket.id);
    socket.data.roomId = null;
    broadcastStatus();
  });
});

// Periodic maintenance: close empty rooms, publish status.
setInterval(() => {
  for (const [id, room] of rooms) {
    if (room.closed) { rooms.delete(id); continue; }
    const noHumans = room.humans.length === 0;
    if (noHumans) {
      if (!room.emptySince) room.emptySince = Date.now();
      if (Date.now() - room.emptySince > 20000) {
        room.dispose();
        rooms.delete(id);
      }
    } else {
      room.emptySince = 0;
      room.fillBots();
    }
  }
  broadcastStatus();
}, 5000);

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[IRONVEIL] server listening on 0.0.0.0:${PORT}  (${MATCH.targetKills} kills / ${Math.round(MATCH.durationMs / 60000)} min)`);
});

process.on('SIGTERM', () => {
  for (const room of rooms.values()) room.dispose();
  process.exit(0);
});
