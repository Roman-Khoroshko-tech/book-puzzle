import {boardError,rateArrangement} from './engine.mjs';

export const progressKey = 'one-more-book-v1';
export const roundKey = 'one-more-book-round-v1';

export function newRound(level) {
  return {state:Object.fromEntries(level.books.map(b => [b.id,{turned:false}])),history:[],finished:false};
}

export function moveBook(level,round,id,place,arranging=false) {
  if (round.finished) return {round};
  if (!Object.hasOwn(round.state,id)) return {round,error:'Невідома книга.'};
  const old = round.state[id];
  if (['cell','x','y','turned'].every(key => old[key] === place[key])) return {round};
  const state = {...round.state,[id]:place};
  const error = boardError(level,state);
  if (error) return {round,error};
  const history = arranging ? [] : [...round.history.slice(-99),round.state];
  const finished = !arranging && level.books.every(b => state[b.id].cell);
  return {round:{state,history,finished},rating:finished ? rateArrangement(level,state) : null};
}

export function undoMove(round) {
  if (!round.history.length || round.finished) return round;
  return {state:round.history.at(-1),history:round.history.slice(0,-1),finished:false};
}

export function restoreRound(level,saved) {
  if (saved?.id !== level.id || !Array.isArray(saved.history) || saved.history.length > 100) return null;
  for (const state of [...saved.history,saved.state]) {
    if (!state || Array.isArray(state) || typeof state !== 'object' ||
        Object.keys(state).length !== level.books.length ||
        !level.books.every(b => Object.hasOwn(state,b.id)) || boardError(level,state) ||
        level.books.every(b => state[b.id].cell)) return null;
  }
  return {state:saved.state,history:saved.history,finished:false};
}

export const bonusTargets = level => level.cells.flatMap(c => (c.decor ?? []).filter(d => d.bonusBook));
export function readProgress(levels,raw) {
  const progress = Object.create(null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return progress;
  for (const l of levels) {
    if (!Object.hasOwn(raw,l.id)) continue;
    const record = raw[l.id];
    if (record === true) progress[l.id] = true;
    else if (record?.scoring === 'grouping' && [1,2,3].includes(record.stars)) {
      const bonuses = Number.isInteger(record.bonuses) && record.bonuses >= 0 &&
        record.bonuses <= bonusTargets(l).length ? record.bonuses : 0;
      progress[l.id] = {scoring:'grouping',stars:record.stars,bonuses};
    }
  }
  return progress;
}

export function bestResult(record,rating) {
  return {scoring:'grouping',stars:Math.max(record?.stars ?? 0,rating.stars),
    bonuses:Math.max(record?.bonuses ?? 0,rating.bonuses.length)};
}

// Завершення у раніше відкритій вкладці не повинно знизити чужі рекорди.
export function mergeProgress(current,stored) {
  for (const [id,record] of Object.entries(stored)) {
    if (!current[id] || current[id] === true) current[id] = record;
    else if (record !== true) {
      current[id].stars = Math.max(current[id].stars,record.stars);
      current[id].bonuses = Math.max(current[id].bonuses,record.bonuses);
    }
  }
}

export function progressSummary(levels,progress) {
  let completed = 0, stars = 0, bonuses = 0, total = 0;
  for (const l of levels) {
    const record = progress[l.id];
    if (record) completed++;
    stars += record?.stars ?? 0;
    bonuses += record?.bonuses ?? 0;
    total += bonusTargets(l).length;
  }
  return {completed,stars,bonuses,total};
}
