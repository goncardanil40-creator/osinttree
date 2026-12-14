// client.js — клиент чата «СВЯЗЬ». Без фреймворков, ES-модуль.

/* ============================== состояние ============================== */
const state = {
  ws: null,
  connected: false,
  joined: false,
  name: '',
  room: '',
  me: null,
  users: [],
  typing: new Map(),      // id -> {name, until}
  reconnectAttempt: 0,
  reconnectTimer: null,
  manualLeave: false,
};

const MAX_TEXT = 2000;
const RECONNECT_DELAYS = [600, 1200, 2500, 5000, 9000, 15000];

/* ============================== DOM ================================== */
const $ = (id) => document.getElementById(id);
const el = {
  gate: $('gate'),
  room: $('room'),
  gateName: $('gateName'),
  gateRoom: $('gateRoom'),
  gateStatus: $('gateStatus'),
  joinBtn: $('joinBtn'),
  createBtn: $('createBtn'),
  genCode: $('genCode'),

  roomCodeLabel: $('roomCodeLabel'),
  copyBtn: $('copyBtn'),
  backBtn: $('backBtn'),
  connDot: $('connDot'),
  connText: $('connText'),
  usersCount: $('usersCount'),
  usersWord: $('usersWord'),
  usersBtn: $('usersBtn'),
  usersBadge: $('usersBadge'),
  usersPanel: $('usersPanel'),
  usersList: $('usersList'),
  usersClose: $('usersClose'),
  inviteBtn: $('inviteBtn'),

  messages: $('messages'),
  emptyState: $('emptyState'),
  typingBar: $('typingBar'),
  input: $('input'),
  sendBtn: $('sendBtn'),
  charCount: $('charCount'),
  toast: $('toast'),
};

/* ============================== утилиты ============================== */
const STORE = {
  get name() { return localStorage.getItem('svyaz.name') || ''; },
  set name(v) { localStorage.setItem('svyaz.name', v); },
};

function toast(text, kind = '') {
  el.toast.textContent = text;
  el.toast.className = 'toast show ' + kind;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.toast.className = 'toast'; }, 2600);
}

function normalizeRoom(v) {
  const s = String(v ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
  return s || 'ОБЩИЙ';
}

function randomCode() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  for (const b of buf) out += a[b % a.length];
  return out;
}

const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
};

const timeStr = (ts) => new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Текст с сохранением переносов + автоссылки. */
function renderText(text) {
  const safe = esc(text);
  const linked = safe.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
    const clean = url.replace(/[.,;:!?)]+$/, '');
    const tail = url.slice(clean.length);
    return `<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${tail}`;
  });
  return linked;
}

/* ============================== WebSocket ============================ */
function wsUrl() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws`;
}

function connect() {
  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) return;

  setConn('connecting');
  let ws;
  try {
    ws = new WebSocket(wsUrl());
  } catch (e) {
    scheduleReconnect();
    return;
  }
  state.ws = ws;

  ws.onopen = () => {
    state.connected = true;
    state.reconnectAttempt = 0;
    setConn('online');
    if (state.room && state.name) {
      send({ t: 'join', room: state.room, name: state.name });
    }
  };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handle(msg);
  };

  ws.onclose = () => {
    const wasJoined = state.joined;
    state.connected = false;
    state.joined = false;
    setConn('offline');
    if (state.manualLeave) return;
    if (wasJoined && state.room) {
      setConn('connecting', 'переподключение…');
      scheduleReconnect();
    }
  };

  ws.onerror = () => {
    // onclose сделает остальное
  };
}

function scheduleReconnect() {
  clearTimeout(state.reconnectTimer);
  const delay = RECONNECT_DELAYS[Math.min(state.reconnectAttempt, RECONNECT_DELAYS.length - 1)];
  state.reconnectAttempt++;
  state.reconnectTimer = setTimeout(() => {
    if (state.manualLeave) return;
    connect();
  }, delay);
  setConn('connecting', `соединение… (попытка ${state.reconnectAttempt})`);
}

function send(obj) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
  try {
    state.ws.send(JSON.stringify(obj));
    return true;
  } catch {
    return false;
  }
}

function setConn(kind, text) {
  el.connDot.className = 'dot ' + (kind === 'online' ? 'online' : kind === 'offline' ? 'offline' : '');
  if (text) el.connText.textContent = text;
  else el.connText.textContent = kind === 'online' ? 'в сети' : kind === 'offline' ? 'нет связи' : 'соединение…';
}

/* ============================== обработчики сервера ================== */
function handle(msg) {
  switch (msg.t) {
    case 'welcome': return onWelcome(msg);
    case 'users': return onUsers(msg);
    case 'msg': return onMessage(msg);
    case 'sys': return onSys(msg);
    case 'typing': return onTyping(msg);
    case 'ack': return onAck(msg);
    case 'err': return onError(msg);
    case 'pong': return;
    default: return;
  }
}

function onWelcome(msg) {
  state.me = msg.you;
  state.joined = true;
  state.room = msg.room;
  setConn('online');

  el.gate.hidden = true;
  el.gate.style.display = 'none';
  el.room.hidden = false;
  el.roomCodeLabel.textContent = msg.room;

  // история
  el.messages.innerHTML = '';
  if (!msg.history || msg.history.length === 0) {
    el.messages.appendChild(el.emptyState);
    el.emptyState.hidden = false;
  } else {
    el.emptyState.hidden = true;
    msg.history.forEach((entry) => {
      if (entry.t === 'msg') appendMessage(entry, entry.authorId === state.me.id);
      else appendSys(entry.text, entry.kind, entry.time);
    });
  }

  updateUrl(msg.room);
  updateUsersCount();
  el.input.focus({ preventScroll: true });
  scrollToBottom(true);
  toast(`Вы в комнате #${msg.room}`, 'ok');
}

function onUsers(msg) {
  state.users = msg.list || [];
  renderUsers();
  updateUsersCount();
}

function onMessage(msg) {
  const mine = state.me && msg.authorId === state.me.id;

  if (mine) {
    // локальное эхо уже на экране — не дублируем, а превращаем его в подтверждённое
    const pendingEl = [...el.messages.querySelectorAll('.msg.pending')].pop();
    if (pendingEl) {
      pendingEl.classList.remove('pending');
      pendingEl.dataset.mid = msg.id;
      delete pendingEl.dataset.pending;
      const time = pendingEl.querySelector('.msg-time');
      if (time) time.textContent = timeStr(msg.time || Date.now());
      scrollToBottom();
      return;
    }
  }

  appendMessage(msg, mine);
  scrollToBottom();
}

function onSys(msg) {
  appendSys(msg.text, msg.kind, msg.time);
  scrollToBottom();
}

function onTyping(msg) {
  if (msg.id === (state.me && state.me.id)) return;
  if (msg.on) {
    state.typing.set(msg.id, { name: msg.name, until: Date.now() + 4000 });
  } else {
    state.typing.delete(msg.id);
  }
  renderTyping();
}

function onAck(msg) {
  // сервер принял сообщение: снимаем «часики» с первого неотправленного
  const pendingEl = el.messages.querySelector('.msg.pending');
  if (pendingEl) {
    pendingEl.classList.remove('pending');
    pendingEl.dataset.mid = msg.id;
  }
}

function onError(msg) {
  toast(msg.text || 'Ошибка', 'bad');
  if (!state.joined) {
    el.gateStatus.textContent = msg.text || 'Не удалось войти';
    el.joinBtn.disabled = false;
  }
}

/* ============================== рендер =============================== */
function appendMessage(msg, mine) {
  const empty = el.messages.querySelector('.messages-empty');
  if (empty) empty.remove();

  const wrap = document.createElement('div');
  wrap.className = 'msg' + (mine ? ' mine' : '') + (mine && msg.pending ? ' pending' : '');
  wrap.dataset.mid = msg.id;

  const initial = (msg.name || '?').trim().charAt(0).toUpperCase();
  wrap.innerHTML = `
    <div class="avatar" style="background:${msg.color || '#63f5ff'}">${esc(initial)}</div>
    <div class="msg-body">
      <div class="msg-head">
        <span class="msg-author" style="color:${msg.color || '#63f5ff'}">${esc(mine ? 'Вы' : msg.name)}</span>
        <span class="msg-time">${timeStr(msg.time || Date.now())}</span>
      </div>
      <div class="bubble">${renderText(msg.text)}</div>
    </div>`;

  el.messages.appendChild(wrap);
  return wrap;
}

function appendSys(text, kind, time) {
  const empty = el.messages.querySelector('.messages-empty');
  if (empty) empty.remove();
  const d = document.createElement('div');
  d.className = 'sys ' + (kind || '');
  d.textContent = text + (time ? ` · ${timeStr(time)}` : '');
  el.messages.appendChild(d);
  return d;
}

function renderUsers() {
  el.usersList.innerHTML = '';
  state.users.forEach((u) => {
    const li = document.createElement('li');
    const mine = state.me && u.id === state.me.id;
    if (mine) li.className = 'me';
    li.innerHTML = `
      <span class="avatar" style="background:${u.color}">${esc(u.name.trim().charAt(0).toUpperCase())}</span>
      <span class="u-name">${esc(u.name)}</span>
      ${mine ? '<span class="u-you">ВЫ</span>' : ''}`;
    el.usersList.appendChild(li);
  });
  if (state.users.length === 0) {
    el.usersList.innerHTML = '<li style="color:#6f8393;font-size:12.5px">пока никого</li>';
  }
}

function updateUsersCount() {
  const n = Math.max(1, state.users.length);
  el.usersCount.textContent = n;
  el.usersWord.textContent = plural(n, 'человек', 'человека', 'человек');
  el.usersBadge.textContent = n;
}

function renderTyping() {
  const t = Date.now();
  for (const [id, v] of state.typing) if (v.until < t) state.typing.delete(id);
  const names = [...state.typing.values()].map((v) => v.name);
  if (names.length === 0) {
    el.typingBar.innerHTML = '';
    return;
  }
  const who = names.length === 1
    ? `${esc(names[0])} печатает`
    : names.length === 2
      ? `${esc(names[0])} и ${esc(names[1])} печатают`
      : `${esc(names.slice(0, 2).join(', '))} и ещё ${names.length - 2} печатают`;
  el.typingBar.innerHTML = `${who}<span class="typing-dots"><i></i><i></i><i></i></span>`;
}

function scrollToBottom(force = false) {
  const m = el.messages;
  const nearBottom = m.scrollHeight - m.scrollTop - m.clientHeight < 160;
  if (force || nearBottom) {
    requestAnimationFrame(() => { m.scrollTop = m.scrollHeight; });
  }
}

/* ============================== действия ============================= */
function joinRoom(name, room) {
  state.name = name;
  state.room = room;
  state.manualLeave = false;
  STORE.name = name;
  el.gateStatus.textContent = '';
  el.joinBtn.disabled = true;

  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
    connect();
    // join отправится в onopen
    setTimeout(() => { el.joinBtn.disabled = false; }, 1200);
    return;
  }
  send({ t: 'join', room, name });
  setTimeout(() => { el.joinBtn.disabled = false; }, 1200);
}

function doSend() {
  const text = el.input.value.replace(/\s+$/g, '');
  if (!text.trim()) return;
  if (!state.joined) { toast('Нет соединения — подождите', 'bad'); return; }

  const ok = send({ t: 'msg', text });
  if (!ok) { toast('Нет соединения с сервером', 'bad'); return; }

  // локальное эхо, чтобы не ждать ответа
  const local = {
    t: 'msg',
    id: 'tmp-' + Math.random().toString(36).slice(2),
    authorId: state.me.id,
    name: state.name,
    color: state.me.color,
    text,
    time: Date.now(),
    pending: true,
  };
  const node = appendMessage(local, true);
  if (node) { node.dataset.pending = '1'; }
  scrollToBottom(true);

  el.input.value = '';
  autoGrow();
  updateCharCount();
  sendTyping(false);
}

let typingSentAt = 0;
function sendTyping(on) {
  if (!state.joined) return;
  const t = Date.now();
  if (on && t - typingSentAt < 900) return;
  typingSentAt = on ? t : 0;
  send({ t: 'typing', on });
}

function leaveRoom() {
  state.manualLeave = true;
  send({ t: 'leave' });
  state.joined = false;
  if (state.ws) {
    try { state.ws.close(1000, 'leave'); } catch { /* ignore */ }
    state.ws = null;
  }
  state.users = [];
  state.typing.clear();
  el.room.hidden = true;
  el.gate.hidden = false;
  el.gate.style.display = '';
  el.messages.innerHTML = '';
  el.messages.appendChild(el.emptyState);
  el.emptyState.hidden = false;
  el.usersPanel.hidden = true;
  setConn('offline', 'не подключено');
  updateUrl('');
}

function updateUrl(room) {
  const url = new URL(location.href);
  if (room) url.searchParams.set('room', room);
  else url.searchParams.delete('room');
  history.replaceState(null, '', url);
}

async function copyInvite() {
  const url = new URL(location.origin + '/');
  url.searchParams.set('room', state.room);
  const text = url.toString();
  try {
    await navigator.clipboard.writeText(text);
    toast('Ссылка скопирована — отправьте другу', 'ok');
  } catch {
    // запасной путь для http/старых браузеров
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast('Ссылка скопирована', 'ok');
    } catch {
      prompt('Скопируйте ссылку:', text);
    }
    ta.remove();
  }
}

function updateCharCount() {
  const len = el.input.value.length;
  el.charCount.textContent = len > 0 ? `${len} / ${MAX_TEXT}` : '';
  el.charCount.className = 'char-count' + (len > MAX_TEXT - 100 ? (len >= MAX_TEXT ? ' bad' : ' warn') : '');
  el.sendBtn.disabled = len === 0 || !state.joined;
}

function autoGrow() {
  el.input.style.height = 'auto';
  el.input.style.height = Math.min(el.input.scrollHeight, 148) + 'px';
}

/* ============================== события ============================== */
el.genCode.addEventListener('click', () => {
  el.gateRoom.value = randomCode();
  el.gateRoom.focus();
});

el.joinBtn.addEventListener('click', () => {
  const name = el.gateName.value.trim().slice(0, 24);
  const room = normalizeRoom(el.gateRoom.value);
  if (!name) {
    el.gateStatus.textContent = 'Введите имя, чтобы другие видели, кто пишет.';
    el.gateName.focus();
    return;
  }
  joinRoom(name, room);
});

el.createBtn.addEventListener('click', () => {
  const name = el.gateName.value.trim().slice(0, 24);
  if (!name) {
    el.gateStatus.textContent = 'Сначала введите имя.';
    el.gateName.focus();
    return;
  }
  el.gateRoom.value = randomCode();
  joinRoom(name, el.gateRoom.value);
});

el.gateName.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); el.gateRoom.focus(); }
});
el.gateRoom.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); el.joinBtn.click(); }
});
el.gateRoom.addEventListener('input', () => {
  el.gateRoom.value = el.gateRoom.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
});

el.sendBtn.addEventListener('click', doSend);

el.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    doSend();
  }
});
el.input.addEventListener('input', () => {
  autoGrow();
  updateCharCount();
  sendTyping(el.input.value.length > 0);
});
el.input.addEventListener('blur', () => sendTyping(false));

el.copyBtn.addEventListener('click', copyInvite);
el.inviteBtn.addEventListener('click', copyInvite);

el.backBtn.addEventListener('click', () => {
  if (state.joined) leaveRoom();
  else leaveRoom();
});

el.usersBtn.addEventListener('click', () => {
  el.usersPanel.hidden = !el.usersPanel.hidden;
});
el.usersClose.addEventListener('click', () => { el.usersPanel.hidden = true; });

document.addEventListener('click', (e) => {
  if (el.usersPanel.hidden) return;
  if (el.usersPanel.contains(e.target) || el.usersBtn.contains(e.target)) return;
  el.usersPanel.hidden = true;
});

window.addEventListener('beforeunload', () => {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    try { state.ws.send(JSON.stringify({ t: 'leave' })); } catch { /* ignore */ }
  }
});

window.addEventListener('online', () => { if (!state.connected && state.room) connect(); });

// периодическая уборка «печатает…» по истечении времени
setInterval(() => { if (state.typing.size) renderTyping(); }, 1200);

/* ============================== авто-вход по ссылке ================== */
(function boot() {
  const params = new URLSearchParams(location.search);
  const roomFromUrl = params.get('room');
  el.gateName.value = STORE.name;
  if (roomFromUrl) el.gateRoom.value = normalizeRoom(roomFromUrl);
  else el.gateRoom.value = 'ОБЩИЙ';

  el.usersPanel.hidden = true;
  setConn('offline', 'не подключено');

  if (roomFromUrl) {
    el.gateStatus.innerHTML = `Вас пригласили в комнату <b style="color:#63f5ff">#${esc(normalizeRoom(roomFromUrl))}</b> — введите имя и входите.`;
  }

  // если имя уже сохранено и есть комната в ссылке — входим сразу
  if (roomFromUrl && STORE.name) {
    joinRoom(STORE.name, normalizeRoom(roomFromUrl));
  } else if (STORE.name) {
    el.gateName.focus({ preventScroll: true });
    el.gateRoom.focus({ preventScroll: true });
  } else {
    el.gateName.focus({ preventScroll: true });
  }

  updateCharCount();
})();

// для отладки
window.__chat = { state, send, joinRoom, leaveRoom };
