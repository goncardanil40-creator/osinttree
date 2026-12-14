// main.js — «ПЛАНЕР-01»: 3D-тренажёр сборки и разборки самолёта.
import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { createMaterials, buildAircraft, AIRCRAFT_CENTER, PART_DEFS } from './parts.js';
import { createWorld } from './world.js';
import { GameAudio } from './audio.js';
import { FX } from './fx.js';
import { MODES, orderFor, checkStep, isComplete as allInstalled, scoreFor, fmtTime as fmt, betterRecord } from './logic.js';

/* ============================ базовое сцена ============================ */
const container = document.getElementById('app');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
} catch (err) {
  document.getElementById('loader').innerHTML =
    '<div class="loader-inner"><div class="plane-loader">✈</div>' +
    '<h1>НЕТ WEBGL</h1><p>Браузер не дал доступ к 3D-ускорению.<br>Включите аппаратное ускорение или откройте игру в Chrome/Firefox.</p></div>';
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.08, 600);

const GROUND_Y = 1.34;
const aircraft = new THREE.Group();
aircraft.position.set(0, GROUND_Y, 0);
scene.add(aircraft);

const world = createWorld(scene, renderer);
const fx = new FX(scene);
const audio = new GameAudio();

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.minDistance = 4.5;
controls.maxDistance = 46;
controls.maxPolarAngle = Math.PI * 0.495;
controls.target.copy(AIRCRAFT_CENTER).add(aircraft.position);
controls.autoRotateSpeed = 0.55;

const HOME_POS = new THREE.Vector3(17.5, 10.2, 19.5);
camera.position.copy(HOME_POS);

/* ============================== самолёт =============================== */
const M = createMaterials();
const parts = buildAircraft(M);
parts.forEach((p) => aircraft.add(p.group));
const byId = Object.fromEntries(parts.map((p) => [p.id, p]));

const BUILD_ORDER = parts.map((p) => p.id);
const DIS_ORDER = [...BUILD_ORDER].reverse();

/* ============================ визуальные хелперы ====================== */
const allMeshes = [];
aircraft.traverse((o) => {
  if (o.isMesh) allMeshes.push(o);
});

const ghostMat = new THREE.MeshBasicMaterial({
  color: 0x63f5ff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide,
});
let ghost = null;
let ghostFor = null;

function buildGhost(part) {
  clearGhost();
  const g = part.group.clone(true);
  g.traverse((o) => {
    if (o.isMesh) {
      o.material = ghostMat;
      o.castShadow = false;
      o.receiveShadow = false;
      o.userData.ghost = true;
    }
    o.userData.ghost = true;
  });
  g.position.set(0, 0, 0);
  g.rotation.set(0, 0, 0);
  aircraft.add(g);
  ghost = g;
  ghostFor = part.id;
}
function clearGhost() {
  if (ghost) {
    aircraft.remove(ghost);
    ghost = null;
    ghostFor = null;
  }
}

const hoverBox = new THREE.BoxHelper(new THREE.Object3D(), 0x63f5ff);
hoverBox.material.depthTest = false;
hoverBox.material.transparent = true;
hoverBox.material.opacity = 0.9;
hoverBox.visible = false;
scene.add(hoverBox);

const focusBox = new THREE.BoxHelper(new THREE.Object3D(), 0xffb03a);
focusBox.material.depthTest = false;
focusBox.material.transparent = true;
focusBox.material.opacity = 0.85;
focusBox.visible = false;
scene.add(focusBox);

/* ============================== состояние ============================= */
const state = {
  mode: 'build',            // build | disassemble
  order: BUILD_ORDER,
  next: 0,
  errors: 0,
  started: 0,
  finished: 0,
  running: false,
  won: false,
  autoDemo: false,
  autoTimer: 0,
  engineOn: false,
  flight: 0,                // 0..1 прогресс демо-полёта
  flying: false,
  focusId: null,
  sound: true,
  rotate: false,
  helpOpen: false,
  propSpeed: 0,
  best: loadBest(),
};

function loadBest() {
  try { return JSON.parse(localStorage.getItem('planer01.best') || '{}'); } catch { return {}; }
}
function saveBest() {
  try { localStorage.setItem('planer01.best', JSON.stringify(state.best)); } catch { /* ignore */ }
}

/* ============================== DOM ================================== */
const labelsLayer = document.getElementById('labels');
const labelEls = new Map();

function ensureLabels() {
  parts.forEach((p, i) => {
    const d = document.createElement('div');
    d.className = 'part-label';
    d.innerHTML = `<span class="pl-num">${String(i + 1).padStart(2, '0')}</span>${p.title}`;
    labelsLayer.appendChild(d);
    labelEls.set(p.id, d);
  });
}
ensureLabels();

const _v = new THREE.Vector3();

function updateLabels() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  parts.forEach((p) => {
    const d = labelEls.get(p.id);
    const show = p.t > 0.22;
    if (!show) { d.style.opacity = '0'; return; }
    // точка над деталью
    _v.set(p.center.x + p.offset.x * p.t, p.center.y + p.offset.y * p.t + p.size.y * 0.5 + 0.32, p.center.z + p.offset.z * p.t);
    aircraft.localToWorld(_v);
    // отсечение по направлению взгляда (без матрицы проекции — она обновляется в рендере)
    const toPoint = _v.clone().sub(camera.position);
    const forward = camera.getWorldDirection(new THREE.Vector3());
    if (toPoint.dot(forward) <= 0.2) { d.style.opacity = '0'; return; }
    _v.project(camera);
    if (_v.x < -1.3 || _v.x > 1.3 || _v.y < -1.3 || _v.y > 1.3) {
      d.style.opacity = '0';
      return;
    }
    const x = (_v.x * 0.5 + 0.5) * w;
    const y = (-_v.y * 0.5 + 0.5) * h;
    d.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateZ(0)`;
    const isNext = state.order[state.next] === p.id && !state.won;
    d.classList.toggle('next', isNext);
    const dist = camera.position.distanceTo(aircraft.position);
    d.style.opacity = String(Math.max(0, Math.min(1, (0.35 + p.t * 0.75) * (dist < 26 ? 1 : 26 / dist))));
  });
}

const el = {
  partsList: document.getElementById('partsList'),
  progressFill: document.getElementById('progressFill'),
  progressText: document.getElementById('progressText'),
  timer: document.getElementById('timer'),
  errors: document.getElementById('errors'),
  score: document.getElementById('score'),
  toast: document.getElementById('toast'),
  tooltip: document.getElementById('tooltip'),
  hint: document.getElementById('hint'),
  modeBuild: document.getElementById('modeBuild'),
  modeDis: document.getElementById('modeDis'),
  btnReset: document.getElementById('btnReset'),
  btnDemo: document.getElementById('btnDemo'),
  btnFlight: document.getElementById('btnFlight'),
  btnEngine: document.getElementById('btnEngine'),
  btnRotate: document.getElementById('btnRotate'),
  btnSound: document.getElementById('btnSound'),
  btnHelp: document.getElementById('btnHelp'),
  helpPanel: document.getElementById('helpPanel'),
  modal: document.getElementById('modal'),
  modalBody: document.getElementById('modalBody'),
  modalClose: document.getElementById('modalClose'),
  stepLabel: document.getElementById('stepLabel'),
  bestLabel: document.getElementById('bestLabel'),
};

/* ============================ UI: список ============================= */
function renderPartsList() {
  el.partsList.innerHTML = '';
  state.order.forEach((id, i) => {
    const p = byId[id];
    const li = document.createElement('button');
    li.className = 'part-item';
    li.dataset.id = id;
    const doneMap = { build: p.installed, disassemble: !p.installed };
    if (doneMap[state.mode]) li.classList.add('done');
    if (i === state.next) li.classList.add('next');
    li.innerHTML = `
      <span class="pi-num">${String(i + 1).padStart(2, '0')}</span>
      <span class="pi-body">
        <span class="pi-title">${p.title}</span>
        <span class="pi-group">${p.def.group}</span>
      </span>
      <span class="pi-state">${doneMap[state.mode] ? '✓' : i === state.next ? '→' : ''}</span>`;
    li.addEventListener('click', () => {
      showHint(p.title, p.hint);
      focusPart(id);
    });
    el.partsList.appendChild(li);
  });
  updateHud();
}

function scrollNextIntoView() {
  const node = el.partsList.querySelector('.part-item.next');
  if (node && node.scrollIntoView) node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function updateHud() {
  const total = state.order.length;
  const done = state.mode === 'build'
    ? state.order.filter((id) => byId[id].installed).length
    : state.order.filter((id) => !byId[id].installed).length;
  const pct = Math.round((done / total) * 100);
  el.progressFill.style.width = pct + '%';
  el.progressText.textContent = `${done} / ${total}`;
  el.errors.textContent = state.errors;
  el.stepLabel.textContent = state.next < total
    ? `${state.mode === 'build' ? 'Установить' : 'Снять'}: ${byId[state.order[state.next]].title}`
    : 'Готово';
  el.score.textContent = computeScore();
  const best = state.best[state.mode];
  el.bestLabel.textContent = best ? `рекорд: ${best.score} очк. / ${fmtTime(best.time)}` : 'рекорд: —';
  // подсветка списка
  [...el.partsList.children].forEach((child, i) => {
    const id = child.dataset.id;
    const p = byId[id];
    const isDone = state.mode === 'build' ? p.installed : !p.installed;
    child.classList.toggle('done', isDone);
    child.classList.toggle('next', i === state.next);
    child.querySelector('.pi-state').textContent = isDone ? '✓' : i === state.next ? '→' : '';
  });
  scrollNextIntoView();
}

function computeScore() {
  if (!state.running && !state.won) return 0;
  const seconds = state.finished ? state.finished : (performance.now() - state.started) / 1000;
  return scoreFor({ seconds, errors: state.errors });
}

const fmtTime = fmt;

let toastTimer = 0;
function toast(msg, kind = '') {
  el.toast.textContent = msg;
  el.toast.className = 'toast show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.className = 'toast'; }, 2600);
}

function showHint(title, text) {
  el.hint.innerHTML = `<strong>${title}</strong><span>${text}</span>`;
  el.hint.classList.add('show');
  clearTimeout(showHint._t);
  showHint._t = setTimeout(() => el.hint.classList.remove('show'), 5200);
}

/* ============================ запуск режима ========================== */
function startMode(mode) {
  state.mode = mode;
  state.order = orderFor(mode, BUILD_ORDER);
  state.next = 0;
  state.errors = 0;
  state.running = false;
  state.won = false;
  state.finished = 0;
  state.flight = 0;
  state.flying = false;
  aircraft.rotation.set(0, 0, 0);
  aircraft.position.set(0, GROUND_Y, 0);
  stopEngine();

  parts.forEach((p) => {
    p.installed = mode === 'disassemble';
    p.targetT = mode === 'build' ? 1 : 0;
    p.t = p.targetT;
    p.group.visible = true;
  });

  el.modeBuild.classList.toggle('active', mode === MODES.BUILD);
  el.modeDis.classList.toggle('active', mode === MODES.DIS);
  state.focusId = null;
  focusTarget = null;
  focusPos = null;
  focusBox.visible = false;
  hoverBox.visible = false;
  el.modal.classList.remove('show');
  renderPartsList();
  refreshGhost();
  el.timer.textContent = '0:00';
  const first = byId[state.order[0]];
  showHint(mode === 'build' ? 'Начинаем сборку' : 'Начинаем разборку',
    `${mode === 'build' ? 'Установить' : 'Снять'} первой нужно: «${first.title}». Кликайте по детали.`);
  if (mode === 'build') {
    camera.position.copy(HOME_POS);
  }
}

function refreshGhost() {
  if (state.next < state.order.length && !state.won) {
    const nextPart = byId[state.order[state.next]];
    if (state.mode === 'build' && !nextPart.installed) buildGhost(nextPart);
    else if (state.mode === 'disassemble' && nextPart.installed) clearGhost();
    else buildGhost(nextPart);
  } else {
    clearGhost();
  }
}

/* ============================== действия ============================= */
function wantInstall(part) {
  if (state.won) return;
  const installed = installedSet();
  const res = checkStep({
    mode: MODES.BUILD, order: state.order, index: state.next, installed, id: part.id,
  });
  if (!res.ok) {
    if (res.reason === 'already') {
      toast(`«${part.title}» уже установлена`, 'warn');
      audio.error();
      return;
    }
    state.errors++;
    state.running = true;
    audio.error();
    toast(`Не сейчас. Сначала: «${byId[res.expected].title}»`, 'bad');
    flashPart(part, 0xff4b3a);
    updateHud();
    return;
  }
  if (!state.running) startTimer();
  part.installed = true;
  part.targetT = 0;
  part.pulse = 1;
  state.next = res.next;
  audio.snap();
  const wp = aircraft.localToWorld(part.center.clone());
  fx.installBurst(wp);
  flashPart(part, 0x6ef3ff);
  showHint(part.title, part.hint);
  if (res.finished) win();
  else {
    const nx = byId[state.order[state.next]];
    toast(`«${part.title}» на месте · далее «${nx.title}»`, 'ok');
  }
  refreshGhost();
  updateHud();
  renderPartsList();
}

function wantRemove(part) {
  if (state.won) return;
  const installed = installedSet();
  const res = checkStep({
    mode: MODES.DIS, order: state.order, index: state.next, installed, id: part.id,
  });
  if (!res.ok) {
    if (res.reason === 'already') {
      toast(`«${part.title}» уже снята`, 'warn');
      audio.error();
      return;
    }
    state.errors++;
    state.running = true;
    audio.error();
    toast(`Нельзя снять раньше времени. Сначала: «${byId[res.expected].title}»`, 'bad');
    flashPart(part, 0xff4b3a);
    updateHud();
    return;
  }
  if (!state.running) startTimer();
  part.installed = false;
  part.targetT = 1;
  state.next = res.next;
  audio.unscrew();
  const wp = aircraft.localToWorld(part.center.clone());
  fx.sparkBurst(wp);
  flashPart(part, 0xffc65a);
  showHint(part.title, part.hint);
  if (res.finished) win();
  else toast(`«${part.title}» снята`, 'ok');
  refreshGhost();
  updateHud();
  renderPartsList();
}

function installedSet() {
  return new Set(parts.filter((p) => p.installed).map((p) => p.id));
}

function flashPart(part, color) {
  part.flash = { t: 0.6, color: new THREE.Color(color) };
}

function startTimer() {
  state.running = true;
  state.started = performance.now();
}

function win() {
  state.won = true;
  state.finished = (performance.now() - state.started) / 1000;
  const score = computeScore();
  audio.success();
  setTimeout(() => audio.milestone(), 500);
  clearGhost();

  // «взрыв радости» из деталей
  const origin = aircraft.localToWorld(new THREE.Vector3(0, 0.4, 0));
  fx.confetti(origin);
  parts.forEach((p) => {
    const c = aircraft.localToWorld(p.center.clone());
    fx.emit(c, { count: 14, color: 0x7df9ff, speed: 2.6, life: 1.1, gravity: -2.4 });
  });

  const key = state.mode;
  const prev = state.best[key];
  const isRecord = betterRecord(prev, { score });
  if (isRecord) {
    state.best[key] = { score, time: state.finished };
    saveBest();
  }
  state.running = false;
  updateHud();

  el.modalBody.innerHTML = `
    <div class="win-badge">${state.mode === 'build' ? 'СБОРКА ЗАВЕРШЕНА' : 'РАЗБОРКА ЗАВЕРШЕНА'}</div>
    <h2>${state.mode === 'build' ? 'Самолёт собран' : 'Все детали сняты'}</h2>
    <div class="win-grid">
      <div><span>Время</span><b>${fmtTime(state.finished)}</b></div>
      <div><span>Ошибки</span><b>${state.errors}</b></div>
      <div><span>Очки</span><b>${score}</b></div>
    </div>
    <p class="win-note">${isRecord ? '★ Новый рекорд!' : `Твой рекорд: ${state.best[key].score} очк.`}</p>
    <div class="win-actions">
      <button class="btn primary" data-act="again">Ещё раз</button>
      <button class="btn" data-act="switch">${state.mode === 'build' ? 'Попробовать разборку' : 'Попробовать сборку'}</button>
      <button class="btn ghost" data-act="fly">Полёт-демо</button>
    </div>`;
  el.modal.classList.add('show');
  el.modal.querySelectorAll('[data-act]').forEach((b) => {
    b.addEventListener('click', () => {
      const act = b.dataset.act;
      el.modal.classList.remove('show');
      if (act === 'again') startMode(state.mode);
      if (act === 'switch') startMode(state.mode === 'build' ? 'disassemble' : 'build');
      if (act === 'fly') { el.modal.classList.remove('show'); startFlight(); }
    });
  });
  if (state.mode === 'build') autoStartEngineSoon();
}

function autoStartEngineSoon() {
  setTimeout(() => {
    if (state.won && state.mode === 'build') startEngine();
  }, 1200);
}

/* =============================== звук/двигатель ======================= */
function startEngine() {
  if (!isComplete()) { toast('Сначала соберите самолёт целиком', 'warn'); return; }
  state.engineOn = true;
  audio.startEngine();
  el.btnEngine.textContent = '◼ Заглушить';
  el.btnEngine.classList.add('on');
  toast('Двигатель запущен', 'ok');
}
function stopEngine() {
  state.engineOn = false;
  audio.stopEngine();
  if (el.btnEngine) {
    el.btnEngine.textContent = '▶ Запустить двигатель';
    el.btnEngine.classList.remove('on');
  }
}
function isComplete() {
  return allInstalled(BUILD_ORDER, installedSet());
}

/* ============================== демо-полёт ============================ */
function startFlight() {
  if (!isComplete()) { toast('Для полёта нужен собранный самолёт', 'warn'); return; }
  if (state.flying) return;
  if (!state.engineOn) startEngine();
  state.flying = true;
  state.flight = 0;
  toast('Полёт-демо: смотрите на вираж', 'ok');
  controls.autoRotate = false;
  el.btnRotate.classList.remove('on');
}

function updateFlight(dt, time) {
  if (!state.flying) return;
  state.flight = Math.min(1, state.flight + dt / 9.5);
  const f = state.flight;
  const lift = Math.sin(Math.PI * Math.min(1, f / 0.9));
  const alt = Math.max(0, lift) * 7.5;
  const roll = Math.sin(f * Math.PI * 2) * 0.42 * lift;
  const pitch = -Math.cos(f * Math.PI * 2) * 0.12 * lift;
  const radius = 7.5 * lift;
  aircraft.position.set(Math.sin(f * Math.PI * 2) * radius * 0.55, GROUND_Y + alt, Math.cos(f * Math.PI * 2) * radius * 0.55 - radius * 0.4);
  aircraft.rotation.set(pitch, -f * 0.55, roll);
  // камера следит мягко
  const desired = aircraft.position.clone().add(new THREE.Vector3(12, 5.5, 13));
  camera.position.lerp(desired, 1 - Math.exp(-dt * 1.4));
  controls.target.lerp(aircraft.position.clone().add(new THREE.Vector3(0, 0.4, 0)), 1 - Math.exp(-dt * 2.2));
  if (f >= 1) {
    state.flying = false;
    aircraft.position.set(0, GROUND_Y, 0);
    aircraft.rotation.set(0, 0, 0);
    audio.dustPuff?.();
    const wp = new THREE.Vector3(0, 0.1, 0);
    fx.dustPuff(wp.clone().add(new THREE.Vector3(0, 0, 1.6)));
    fx.dustPuff(wp.clone().add(new THREE.Vector3(0, 0, -1.6)));
    toast('Касание. Полёт завершён', 'ok');
    if (state.engineOn) audio.setEngineLoad(0.15);
  }
}

/* ============================ интерактив ============================== */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hovered = null;
let pointerDownAt = null;
let focusTarget = null;
let focusPos = null;

function setPointer(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
}

function pickPart() {
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(aircraft.children, true);
  for (const h of hits) {
    let o = h.object;
    if (o.userData.ghost) continue;
    while (o && !o.userData.partId && o.parent) o = o.parent;
    if (o && o.userData.partId) return { part: byId[o.userData.partId], point: h.point };
  }
  return null;
}

renderer.domElement.addEventListener('pointermove', (e) => {
  setPointer(e);
  const hit = pickPart();
  hovered = hit ? hit.part : null;

  if (hovered) {
    hoverBox.setFromObject(hovered.group);
    hoverBox.visible = true;
    const expected = state.order[state.next];
    hoverBox.material.color.set(hovered.id === expected && !state.won ? 0x6ef3ff : 0x8aa0b4);
    el.tooltip.textContent = hovered.title;
    el.tooltip.style.transform = `translate(${e.clientX + 16}px, ${e.clientY + 14}px)`;
    el.tooltip.classList.add('show');
    renderer.domElement.style.cursor = (hovered.id === expected && !state.won) ? 'pointer' : 'default';
  } else {
    hoverBox.visible = false;
    el.tooltip.classList.remove('show');
    renderer.domElement.style.cursor = 'grab';
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  pointerDownAt = { x: e.clientX, y: e.clientY, t: performance.now() };
  audio.resume();
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (!pointerDownAt) return;
  const moved = Math.hypot(e.clientX - pointerDownAt.x, e.clientY - pointerDownAt.y);
  const dt = performance.now() - pointerDownAt.t;
  pointerDownAt = null;
  if (moved > 6 || dt > 700) return;      // это был поворот камеры
  setPointer(e);
  const hit = pickPart();
  if (!hit) return;
  audio.init();
  if (state.mode === 'build') wantInstall(hit.part);
  else wantRemove(hit.part);
});

/* клик по пустому месту — снять фокус */
renderer.domElement.addEventListener('dblclick', () => {
  focusTarget = null;
  focusPos = null;
  focusBox.visible = false;
});

/* ============================== камера-фокус ========================== */
function focusPart(id) {
  const p = byId[id];
  if (!p) return;
  state.focusId = id;
  const wp = aircraft.localToWorld(p.center.clone());
  focusTarget = wp;
  const dir = camera.position.clone().sub(controls.target).normalize();
  const dist = Math.max(5.5, p.size.length() * 1.55);
  focusPos = wp.clone().add(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, 1.1, 0));
  focusBox.setFromObject(p.group);
  focusBox.visible = true;
  clearTimeout(focusPart._t);
  focusPart._t = setTimeout(() => { focusBox.visible = false; }, 4000);
}

/* ============================== анимация ============================== */
const clock = new THREE.Clock();
let elapsed = 0;
let hudAccum = 0;
let shadowAccum = 0;

function updateParts(dt, time) {
  const k = 1 - Math.exp(-dt * 4.6);
  parts.forEach((p) => {
    p.t += (p.targetT - p.t) * k;
    const t = p.t;
    const bob = t > 0.05 ? Math.sin(time * 1.6 + p.driftPhase) * 0.075 * t : 0;
    const side = t > 0.05 ? Math.cos(time * 1.1 + p.driftPhase) * 0.055 * t : 0;
    p.group.position.set(p.offset.x * t, p.offset.y * t + bob, p.offset.z * t + side);

    const targetQ = t > 0.5 ? p.explode : new THREE.Quaternion();
    p.group.quaternion.slerp(targetQ, 1 - Math.exp(-dt * 3.4));

    // «щелчок» фиксации: короткий упругий импульс масштаба
    if (p.pulse > 0) {
      p.pulse = Math.max(0, p.pulse - dt * 2.6);
      const k = 1 + Math.sin((1 - p.pulse) * Math.PI) * 0.055 * p.pulse;
      p.group.scale.copy(p.baseScale).multiplyScalar(k);
    } else {
      p.group.scale.copy(p.baseScale);
    }

    if (p.flash && p.flash.t > 0) p.flash.t -= dt;
  });

  // «призрак» пульсирует
  if (ghost) {
    ghostMat.opacity = 0.1 + (Math.sin(time * 2.6) * 0.5 + 0.5) * 0.13;
  }
}

function updateAircraftAnim(dt, time) {
  const running = state.engineOn;
  const prop = byId.prop.built;
  const targetProp = running ? 34 : 0;
  state.propSpeed += (targetProp - state.propSpeed) * (1 - Math.exp(-dt * 2.4));
  prop.spinner.rotation.x += state.propSpeed * dt;
  prop.blur.material.opacity += ((running ? 0.16 : 0) - prop.blur.material.opacity) * (1 - Math.exp(-dt * 3));
  prop.blur.rotation.x = prop.spinner.rotation.x;

  if (running) {
    audio.setEngineLoad(0.35 + state.propSpeed / 60);
    // вибрация корпуса
    const amp = 0.006;
    if (!state.flying) {
      aircraft.position.x = Math.sin(time * 42) * amp;
      aircraft.position.y = GROUND_Y + Math.sin(time * 51) * amp * 0.7;
    }
    // дым из выхлопа
    if (Math.random() < dt * 7) {
      const wp = aircraft.localToWorld(new THREE.Vector3(1.9, -0.15, Math.random() > 0.5 ? 0.34 : -0.34));
      fx.smokePuff(wp, new THREE.Vector3(-1, 0.2, 0));
    }
  } else if (!state.flying) {
    aircraft.position.x = 0;
    aircraft.position.y = GROUND_Y;
  }

  // рули живут: покачиваются при работе двигателя и при полёте
  const wig = (running ? 0.09 : 0.02) + (state.flying ? 0.16 : 0);
  const ph = time * (state.flying ? 2.2 : 0.9);
  if (byId.wingL.built.aileron) {
    const a = Math.sin(ph) * wig;
    byId.wingL.built.aileron.rotation.z = a;
    byId.wingR.built.aileron.rotation.z = -a;
  }
  if (byId.tailplane.built.elevator) {
    byId.tailplane.built.elevator.rotation.z = Math.sin(ph * 0.7) * wig * 0.8;
  }
  if (byId.fin.built.rudder) {
    byId.fin.built.rudder.rotation.y = Math.sin(ph * 0.55 + 1) * wig * 0.7;
  }

  // приборы
  byId.panel.built.needles.forEach((n) => {
    const base = running ? 0.5 : 0.12;
    n.pivot.rotation.x = -1.2 + (base + Math.sin(time * n.speed * 0.7 + n.phase) * 0.45 + 0.45) * 2.1;
  });

  // колёса: крутятся в полёте/на разбеге
  const wheelSpin = state.flying ? dt * 6 : 0;
  byId.gear.built.wheels.forEach((w) => { w.rotation.z -= wheelSpin; });
  byId.tailwheel.built.wheel.rotation.z -= wheelSpin * 1.2;

  // навигационные огни: стробирование
  const strobe = (time % 1.6) < 0.12;
  byId.wingL.built.navLight.visible = true;
  byId.wingR.built.navLight.visible = true;
  byId.wingL.built.navLight.material.emissiveIntensity = 1.2 + Math.sin(time * 5) * 0.6;
  byId.wingR.built.navLight.material.emissiveIntensity = 1.2 + Math.sin(time * 5 + 1) * 0.6;
  byId.fin.built.beacon.visible = strobe || (time % 1.6) > 1.2;
}

function updateCameraRig(dt) {
  if (focusTarget) {
    controls.target.lerp(focusTarget, 1 - Math.exp(-dt * 5));
    if (focusPos) camera.position.lerp(focusPos, 1 - Math.exp(-dt * 4));
    if (camera.position.distanceTo(focusPos || camera.position) < 0.12) {
      focusTarget = null;
      focusPos = null;
    }
  } else if (!state.flying && !controls.autoRotate) {
    // плавный возврат цели к самолёту
    const want = aircraft.position.clone().add(AIRCRAFT_CENTER);
    controls.target.lerp(want, 1 - Math.exp(-dt * 1.6));
  }
}

/* ============================== авто-демо ============================= */
function tickAutoDemo(dt) {
  if (!state.autoDemo) return;
  state.autoTimer -= dt;
  if (state.autoTimer > 0) return;
  state.autoTimer = 0.85;
  if (state.won) { state.autoDemo = false; el.btnDemo.classList.remove('on'); return; }
  const id = state.order[state.next];
  if (!id) return;
  const p = byId[id];
  if (state.mode === 'build' && !p.installed) wantInstall(p);
  else if (state.mode === 'disassemble' && p.installed) wantRemove(p);
}

/* ================================ цикл ================================ */
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  world.update(elapsed, dt);
  updateParts(dt, elapsed);
  updateAircraftAnim(dt, elapsed);
  updateFlight(dt, elapsed);
  updateCameraRig(dt);
  tickAutoDemo(dt);
  fx.update(dt);

  controls.update();

  if (state.running && !state.won) {
    el.timer.textContent = fmtTime((performance.now() - state.started) / 1000);
  }
  hudAccum += dt;
  if (hudAccum > 0.4) { hudAccum = 0; if (state.running && !state.won) el.score.textContent = computeScore(); }
  updateLabels();
  if (hoverBox.visible && hovered) hoverBox.setFromObject(hovered.group);

  // экономия: тени считаются только у деталей рядом с камерой
  shadowAccum += dt;
  if (shadowAccum > 0.25) {
    shadowAccum = 0;
    parts.forEach((p) => {
      const near = camera.position.distanceTo(aircraft.localToWorld(p.center.clone())) < 34;
      p.group.traverse((o) => { if (o.isMesh) o.castShadow = near; });
    });
  }
  if (focusBox.visible && state.focusId) {
    const p = byId[state.focusId];
    if (p) focusBox.setFromObject(p.group);
    focusBox.material.opacity = 0.5 + Math.sin(elapsed * 4) * 0.3;
  }

  renderer.render(scene, camera);
}

/* =============================== события ============================== */
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) clock.stop();
  else clock.start();
});

el.modeBuild.addEventListener('click', () => { audio.init(); audio.resume(); startMode('build'); });
el.modeDis.addEventListener('click', () => { audio.init(); audio.resume(); startMode('disassemble'); });
el.btnReset.addEventListener('click', () => startMode(state.mode));

el.btnDemo.addEventListener('click', () => {
  audio.init(); audio.resume();
  state.autoDemo = !state.autoDemo;
  state.autoTimer = 0.4;
  el.btnDemo.classList.toggle('on', state.autoDemo);
  toast(state.autoDemo ? 'Авто-демо: детали ставятся сами' : 'Авто-демо выключено', 'ok');
});

el.btnFlight.addEventListener('click', () => { audio.init(); audio.resume(); startFlight(); });

el.btnEngine.addEventListener('click', () => {
  audio.init(); audio.resume();
  if (state.engineOn) { stopEngine(); toast('Двигатель заглушён', 'warn'); }
  else startEngine();
});

el.btnRotate.addEventListener('click', () => {
  state.rotate = !state.rotate;
  controls.autoRotate = state.rotate;
  el.btnRotate.classList.toggle('on', state.rotate);
  if (state.rotate) toast('Камера облетает самолёт', 'ok');
});

el.btnSound.addEventListener('click', () => {
  audio.init(); audio.resume();
  state.sound = !state.sound;
  audio.setEnabled(state.sound);
  el.btnSound.classList.toggle('off', !state.sound);
  el.btnSound.textContent = state.sound ? '♪ Звук' : '♪ Без звука';
});

el.btnHelp.addEventListener('click', () => {
  state.helpOpen = !state.helpOpen;
  el.helpPanel.classList.toggle('show', state.helpOpen);
});
document.getElementById('helpClose').addEventListener('click', () => {
  state.helpOpen = false;
  el.helpPanel.classList.remove('show');
});
el.modalClose.addEventListener('click', () => el.modal.classList.remove('show'));

/* клавиатура */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  switch (e.key.toLowerCase()) {
    case 'e': {
      // взрыв-схема / назад
      const exploded = parts.some((p) => !p.installed);
      parts.forEach((p) => {
        p.installed = exploded;
        p.targetT = exploded ? 0 : 1;
      });
      state.next = 0;
      state.mode = exploded ? MODES.BUILD : MODES.DIS;
      state.order = orderFor(state.mode, BUILD_ORDER);
      state.won = false;
      state.running = false;
      state.engineOn = false;
      audio.stopEngine();
      el.modeBuild.classList.toggle('active', exploded);
      el.modeDis.classList.toggle('active', !exploded);
      refreshGhost(); renderPartsList();
      audio.explode();
      toast(exploded ? 'Детали возвращены на места' : 'Взрыв-схема: все детали разлетелись', 'ok');
      break;
    }
    case 'f': startFlight(); break;
    case 'r': startMode(state.mode); break;
    case ' ': e.preventDefault(); el.btnDemo.click(); break;
    case 'escape':
      el.helpPanel.classList.remove('show');
      el.modal.classList.remove('show');
      state.helpOpen = false;
      break;
    default: break;
  }
});

/* =============================== старт ================================ */
startMode(MODES.BUILD);
camera.position.copy(HOME_POS);
controls.target.copy(AIRCRAFT_CENTER).add(aircraft.position);
setTimeout(() => {
  showHint('ПЛАНЕР-01', 'Кликайте по детали, чтобы поставить её на место. Порядок указан справа.');
}, 700);
animate();

/* отладка */
window.__game = {
  scene, camera, parts, state, byId, startMode,
  wantInstall, wantRemove, startFlight, startEngine, stopEngine, installedSet, isComplete,
  updateLabels, labelEls,
};
