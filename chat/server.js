#!/usr/bin/env node
/**
 * chat/server.js — «СВЯЗЬ»: real-time чат на чистом Node.js, без зависимостей.
 *
 * Умеет:
 *   • раздавать статику (весь репозиторий: /chat/, /game/, старый сайт по /arbor)
 *   • WebSocket (RFC 6455) на /ws — реализация своя, никаких npm-пакетов
 *   • комнаты по коду, история последних сообщений в памяти, presence, «печатает…»
 *
 * Запуск:  node chat/server.js        (порт 8081 по умолчанию)
 *          PORT=3000 node chat/server.js
 */

'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8081);
const HOST = process.env.HOST || '0.0.0.0';

/* ============================== лимиты ============================== */
const LIMITS = {
  nameMax: 24,
  textMax: 2000,
  historyPerRoom: 150,
  maxRooms: 500,
  maxClientsPerRoom: 60,
  maxFrameBytes: 64 * 1024,
  rateWindowMs: 10_000,
  rateMaxMessages: 20,
  idlePingMs: 30_000,
  idleTimeoutMs: 75_000,
};

/* ============================== комнаты ============================= */
/** @type {Map<string, {clients: Map<string, Client>, history: Array, createdAt: number}>} */
const rooms = new Map();
let nextClientId = 1;

function getRoom(code) {
  let room = rooms.get(code);
  if (!room) {
    if (rooms.size >= LIMITS.maxRooms) {
      // выкидываем самую старую пустую комнату
      for (const [key, r] of rooms) {
        if (r.clients.size === 0) { rooms.delete(key); break; }
      }
    }
    room = { clients: new Map(), history: [], createdAt: Date.now() };
    rooms.set(code, room);
  }
  return room;
}

/* ============================== утилиты ============================= */
function clampStr(v, max) {
  if (typeof v !== 'string') return '';
  // убираем управляющие символы, кроме перевода строки и табуляции
  const cleaned = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

function normalizeRoom(v) {
  const s = String(v ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
  return s || 'ОБЩИЙ';
}

function makeRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.randomBytes(6);
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

function colorFor(seed) {
  const palette = [
    '#63f5ff', '#ffb03a', '#77e78a', '#ff7a6b', '#c48bff',
    '#5ec8ff', '#ffd166', '#8affc1', '#ff9ecb', '#a6b8ff',
  ];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

const now = () => Date.now();

/* ============================== WebSocket =========================== */
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsAccept(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

/** Записать кадр (сервер → клиент, без маски). */
function wsFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

const OP = { CONT: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };

class Client {
  constructor(socket, ip) {
    this.id = 'c' + nextClientId++;
    this.socket = socket;
    this.ip = ip;
    this.name = 'Гость';
    this.room = null;
    this.alive = true;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = 0;
    this.msgTimes = [];
    this.pendingClose = false;
  }

  send(obj) {
    if (this.socket.destroyed || this.pendingClose) return;
    try {
      const payload = JSON.stringify(obj);
      this.socket.write(wsFrame(OP.TEXT, payload));
    } catch {
      this.terminate();
    }
  }

  sendRaw(opcode, payload) {
    if (this.socket.destroyed || this.pendingClose) return;
    try { this.socket.write(wsFrame(opcode, payload)); } catch { this.terminate(); }
  }

  close(code = 1000, reason = '') {
    if (this.pendingClose) return;
    this.pendingClose = true;
    const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
    payload.writeUInt16BE(code, 0);
    payload.write(reason, 2);
    this.sendRaw(OP.CLOSE, payload);
    setTimeout(() => this.terminate(), 200);
  }

  terminate() {
    try { this.socket.destroy(); } catch { /* уже */ }
  }
}

/** Разбор входящего потока на кадры. */
function handleSocketData(client, chunk) {
  client.buffer = Buffer.concat([client.buffer, chunk]);

  while (client.buffer.length >= 2) {
    const b0 = client.buffer[0];
    const b1 = client.buffer[1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let offset = 2;

    if (len === 126) {
      if (client.buffer.length < offset + 2) return;
      len = client.buffer.readUInt16BE(offset);
      offset += 2;
    } else if (len === 127) {
      if (client.buffer.length < offset + 8) return;
      const big = client.buffer.readBigUInt64BE(offset);
      if (big > BigInt(LIMITS.maxFrameBytes)) { client.close(1009, 'too big'); return; }
      len = Number(big);
      offset += 8;
    }

    if (len > LIMITS.maxFrameBytes) {
      client.close(1009, 'too big');
      return;
    }

    // клиент обязан маскировать кадры
    let mask = null;
    if (masked) {
      if (client.buffer.length < offset + 4) return;
      mask = client.buffer.subarray(offset, offset + 4);
      offset += 4;
    }

    if (client.buffer.length < offset + len) return;

    let payload = client.buffer.subarray(offset, offset + len);
    if (masked && mask) {
      const copy = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) copy[i] = payload[i] ^ mask[i & 3];
      payload = copy;
    }
    client.buffer = client.buffer.subarray(offset + len);

    // управляющие кадры
    if (opcode === OP.PING) { client.sendRaw(OP.PONG, payload); continue; }
    if (opcode === OP.PONG) { client.alive = true; continue; }
    if (opcode === OP.CLOSE) {
      client.pendingClose = true;
      client.terminate();
      return;
    }

    // фрагментация
    if (opcode === OP.CONT) {
      client.fragments.push(payload);
      const total = client.fragments.reduce((n, b) => n + b.length, 0);
      if (total > LIMITS.maxFrameBytes) { client.close(1009, 'too big'); return; }
      if (!fin) continue;
      const full = Buffer.concat(client.fragments);
      const op = client.fragmentOpcode;
      client.fragments = [];
      client.fragmentOpcode = 0;
      if (op === OP.TEXT) onMessage(client, full.toString('utf8'));
      continue;
    }

    if (!fin) {
      client.fragmentOpcode = opcode;
      client.fragments = [payload];
      continue;
    }

    if (opcode === OP.TEXT) onMessage(client, payload.toString('utf8'));
    else if (opcode === OP.BINARY) {
      // бинарные кадры не поддерживаем — вежливо игнорируем
    }
  }
}

/* ============================== логика чата ========================= */
function broadcast(roomCode, obj, exceptId = null) {
  const room = rooms.get(roomCode);
  if (!room) return 0;
  let n = 0;
  for (const [id, c] of room.clients) {
    if (id === exceptId) continue;
    c.send(obj);
    n++;
  }
  return n;
}

function presence(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const list = [...room.clients.values()]
    .map((c) => ({ id: c.id, name: c.name, color: c.color || colorFor(c.id), joinedAt: c.joinedAt }))
    .sort((a, b) => a.joinedAt - b.joinedAt);
  broadcast(roomCode, { t: 'users', list, count: list.length });
}

function pushHistory(roomCode, entry) {
  const room = rooms.get(roomCode);
  if (!room) return;
  room.history.push(entry);
  if (room.history.length > LIMITS.historyPerRoom) {
    room.history.splice(0, room.history.length - LIMITS.historyPerRoom);
  }
}

function onMessage(client, raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    client.send({ t: 'err', text: 'Некорректное сообщение' });
    return;
  }
  if (!data || typeof data !== 'object') return;

  switch (data.t) {
    case 'join': return handleJoin(client, data);
    case 'msg': return handleChat(client, data);
    case 'typing': return handleTyping(client, data);
    case 'ping': return client.send({ t: 'pong', time: now() });
    case 'leave': return handleLeave(client, 'ушёл');
    default: return;
  }
}

function handleJoin(client, data) {
  if (client.room) return;   // повторный join игнорируем
  const roomCode = normalizeRoom(data.room);
  const name = clampStr(String(data.name ?? '').trim(), LIMITS.nameMax) || 'Гость';
  const room = getRoom(roomCode);

  if (room.clients.size >= LIMITS.maxClientsPerRoom) {
    client.send({ t: 'err', text: `В комнате уже ${LIMITS.maxClientsPerRoom} человек — попробуйте другой код` });
    client.close(1013, 'room full');
    return;
  }

  client.name = name;
  client.room = roomCode;
  client.color = colorFor(client.id + name);
  client.joinedAt = now();
  client.msgTimes = [];
  room.clients.set(client.id, client);

  client.send({
    t: 'welcome',
    you: { id: client.id, name: client.name, color: client.color },
    room: roomCode,
    history: room.history,
    createdAt: room.createdAt,
  });
  presence(roomCode);

  const sys = { t: 'sys', text: `${name} подключился`, time: now(), kind: 'join', name };
  // системное сообщение о входе — всем, включая вошедшего
  broadcast(roomCode, sys);
  pushHistory(roomCode, { t: 'sys', text: sys.text, time: sys.time, kind: 'join' });
  console.log(`[join] ${name} → #${roomCode} (${room.clients.size} в комнате, ip ${client.ip})`);
}

function handleChat(client, data) {
  if (!client.room) {
    client.send({ t: 'err', text: 'Сначала войдите в комнату' });
    return;
  }
  // антифлуд
  const t = now();
  client.msgTimes = client.msgTimes.filter((x) => t - x < LIMITS.rateWindowMs);
  if (client.msgTimes.length >= LIMITS.rateMaxMessages) {
    client.send({ t: 'err', text: 'Слишком часто — подождите пару секунд' });
    return;
  }
  client.msgTimes.push(t);

  const text = clampStr(String(data.text ?? '').replace(/\r\n/g, '\n').trim(), LIMITS.textMax);
  if (!text) return;

  const entry = {
    t: 'msg',
    id: crypto.randomUUID(),
    authorId: client.id,
    name: client.name,
    color: client.color,
    text,
    time: t,
  };
  pushHistory(client.room, entry);
  broadcast(client.room, entry);
  client.send({ t: 'ack', id: entry.id, time: entry.time });
}

function handleTyping(client, data) {
  if (!client.room) return;
  broadcast(client.room, {
    t: 'typing',
    id: client.id,
    name: client.name,
    on: Boolean(data.on),
  }, client.id);
}

function handleLeave(client, reason = 'вышел') {
  if (!client.room) return;
  const roomCode = client.room;
  const room = rooms.get(roomCode);
  const name = client.name;
  if (room) room.clients.delete(client.id);
  client.room = null;

  if (room) {
    broadcast(roomCode, { t: 'sys', text: `${name} ${reason}`, time: now(), kind: 'leave' });
    pushHistory(roomCode, { t: 'sys', text: `${name} ${reason}`, time: now(), kind: 'leave' });
    presence(roomCode);
    if (room.clients.size === 0) {
      // пустую комнату держим недолго
      setTimeout(() => {
        const r = rooms.get(roomCode);
        if (r && r.clients.size === 0) rooms.delete(roomCode);
      }, 10 * 60 * 1000).unref?.();
    }
    console.log(`[leave] ${name} ← #${roomCode} (${room.clients.size} в комнате)`);
  }
}

/* ============================== статика ============================= */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function sendFile(res, filePath, extraHeaders = {}) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 — файл не найден');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=60',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    };
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(url.pathname);

  // карта удобных адресов
  if (pathname === '/' || pathname === '/chat' || pathname === '/chat/') {
    return sendFile(res, path.join(ROOT, 'chat', 'index.html'));
  }
  if (pathname === '/arbor' || pathname === '/arbor/') {
    return sendFile(res, path.join(ROOT, 'index.html'));
  }
  if (pathname === '/game') {
    res.writeHead(302, { Location: '/game/' });
    return res.end();
  }
  if (pathname.endsWith('/')) pathname += 'index.html';

  // защита от выхода за пределы каталога
  let filePath = path.normalize(path.join(ROOT, pathname));
  // ассеты чата (client.js, style.css) лежат в chat/, а страница отдаётся с корня
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    const chatPath = path.normalize(path.join(ROOT, 'chat', pathname));
    if (chatPath.startsWith(path.join(ROOT, 'chat') + path.sep) && fs.existsSync(chatPath) && fs.statSync(chatPath).isFile()) {
      filePath = chatPath;
    }
  }
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 — доступ запрещён');
  }
  // не отдаём служебное
  if (/[\\/](\.git|node_modules|\.env)([\\/]|$)/.test(filePath) || filePath.endsWith('.session')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404 — файл не найден');
  }
  return sendFile(res, filePath);
}

/* ============================== HTTP + upgrade ====================== */
const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      rooms: rooms.size,
      clients: [...rooms.values()].reduce((n, r) => n + r.clients.size, 0),
      uptime: Math.round(process.uptime()),
    }));
    return;
  }
  serveStatic(req, res);
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();

  if (url.pathname !== '/ws' || upgrade !== 'websocket' || !key) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${wsAccept(key)}`,
    '\r\n',
  ];
  socket.write(headers.join('\r\n'));

  const ip = (req.headers['x-forwarded-for'] || socket.remoteAddress || '').toString().split(',')[0].trim();
  const client = new Client(socket, ip);

  socket.setNoDelay(true);
  socket.setKeepAlive(true, 30_000);
  socket.on('data', (chunk) => handleSocketData(client, chunk));
  socket.on('error', () => handleLeave(client, 'потерял связь'));
  socket.on('close', () => handleLeave(client, 'отключился'));
  socket.on('end', () => handleLeave(client, 'отключился'));

  if (head && head.length) handleSocketData(client, head);

  // пустой «join» не нужен: клиент пришлёт сам
});

/* heartbeat: пингуем, чтобы прокси не рвал соединение */
const heartbeat = setInterval(() => {
  for (const room of rooms.values()) {
    for (const c of room.clients.values()) {
      if (!c.alive) {
        handleLeave(c, 'отключился');
        c.terminate();
        continue;
      }
      c.alive = false;
      c.sendRaw(OP.PING, Buffer.alloc(0));
    }
  }
}, LIMITS.idlePingMs);
heartbeat.unref?.();

/* ============================== старт =============================== */
server.listen(PORT, HOST, () => {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(nets)) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) ips.push(n.address);
    }
  }
  console.log('');
  console.log('  ┌─────────────────────────────────────────────┐');
  console.log('  │   СВЯЗЬ · real-time чат (без зависимостей)  │');
  console.log('  └─────────────────────────────────────────────┘');
  console.log(`  локально:      http://localhost:${PORT}/`);
  ips.forEach((ip) => console.log(`  в сети:        http://${ip}:${PORT}/`));
  console.log(`  игра:          http://localhost:${PORT}/game/`);
  console.log(`  старый сайт:   http://localhost:${PORT}/arbor`);
  console.log(`  проверка:      http://localhost:${PORT}/health`);
  console.log('');
  console.log(`  комнат в памяти: ${rooms.size} · лимит сообщений: ${LIMITS.rateMaxMessages}/${LIMITS.rateWindowMs / 1000} c`);
  console.log('  остановить: Ctrl+C');
  console.log('');
});

process.on('SIGINT', () => {
  console.log('\n  сервер остановлен, соединения закрыты');
  for (const room of rooms.values()) {
    for (const c of room.clients.values()) c.close(1001, 'server shutdown');
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
});

module.exports = { server, rooms };
