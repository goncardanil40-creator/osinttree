// logic.js — чистая игровая логика без DOM и Three.js (легко тестируется).

export const MODES = { BUILD: 'build', DIS: 'disassemble' };

/** Порядок работ: сборка — как в PART_DEFS, разборка — реверс. */
export function orderFor(mode, ids) {
  return mode === MODES.BUILD ? [...ids] : [...ids].reverse();
}

/**
 * Проверка хода. Возвращает:
 *  { ok:false, reason:'already'|'wrong' } или { ok:true, next, finished }
 * installed: Set уже установленных id.
 */
export function checkStep({ mode, order, index, installed, id }) {
  const expected = order[index];
  const isInstalled = installed.has(id);
  if (mode === MODES.BUILD) {
    if (isInstalled) return { ok: false, reason: 'already' };
  } else if (!isInstalled) {
    return { ok: false, reason: 'already' };
  }
  if (id !== expected) return { ok: false, reason: 'wrong', expected };
  return { ok: true, next: index + 1, finished: index + 1 >= order.length };
}

export function isComplete(order, installed) {
  return order.every((id) => installed.has(id));
}

/**
 * Очки: 1200 базовых, минус 3.2 за секунду и 40 за ошибку, не ниже 0.
 */
export function scoreFor({ seconds, errors }) {
  const s = 1200 - seconds * 3.2 - errors * 40;
  return Math.max(0, Math.round(s));
}

export function fmtTime(sec) {
  const v = Math.max(0, Math.floor(sec));
  const m = Math.floor(v / 60);
  const s = v % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Рекорд обновляется только при большем количестве очков. */
export function betterRecord(prev, next) {
  if (!prev) return true;
  return next.score > prev.score;
}
