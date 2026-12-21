import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boardError, restorePlan, snap, validate} from './engine.mjs';
import {bestResult, moveBook, newRound, progressSummary} from './session.mjs';

const load = name => JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
const pack = load('levels.json');
const campaign = validate(pack);
const solutions = load('docs/solutions.json');

test('Жанр має сталий колір, а різні жанри одного рівня відрізняються',()=>{
  const palette = new Map();
  for (const level of pack.levels) {
    const used = new Map();
    for (const {genre,color} of level.books) {
      if (!genre) continue;
      if (palette.has(genre)) assert.equal(color,palette.get(genre),genre);
      if (used.has(color)) assert.equal(genre,used.get(color),level.id);
      palette.set(genre,color);
      used.set(color,genre);
    }
  }
  const legacy = structuredClone(pack.levels.find(l=>l.id==='window'));
  legacy.books[2].color = '#123456';
  const [playable] = validate({levels:[legacy]});
  assert.equal(playable.books[2].color,playable.books[0].color);
  assert.equal(legacy.books[2].color,'#123456');
});

test('Порядок та ID попередньої кампанії збережено для відкриття рівня 31', () => {
  const original = [
    'first','genres','series','window','collection','level-6','postcards','bookends','prologue','bridge',
    'stairs','nook','kite','roofs','loft','cafe','harbour','midnight','nursery','greenhouse',
    'zigzag','arch','mirror','frame','spiral','launch','comets','swarm','tower','ruska'
  ];
  assert.deepEqual(campaign.slice(0,30).map(l=>l.id),original);
});

test('Кампанія має 50 різних шаф і розв’язок для кожної', () => {
  assert.equal(campaign.length,50);
  assert.deepEqual(Object.keys(solutions).sort(),campaign.map(l => l.id).sort());
  const shapes = new Set();
  for (const level of pack.levels) {
    // Порівнюємо зайняті клітинки без зсуву, ідентифікаторів і внутрішніх стиків.
    const left = Math.min(...level.cells.map(c => c.x));
    const top = Math.min(...level.cells.map(c => c.y));
    const pixels = [];
    for (const cell of level.cells) {
      for (let y=0; y<cell.h; y++) for (let x=0; x<cell.w; x++)
        pixels.push([cell.x+x-left,cell.y+y-top]);
    }
    const key = JSON.stringify(pixels.sort());
    assert.ok(!shapes.has(key),level.id);
    shapes.add(key);
  }
});

function replay(level) {
  let round = newRound(level);
  const moves = solutions[level.id];
  assert.equal(moves.length,level.books.length);
  const previews = new Map();
  let result;
  for (const [i,{id,...place}] of moves.entries()) {
    const step = level.id+' / '+(i+1)+' / '+id;
    const cell = level.cells.find(c => c.id === place.cell);
    assert.ok(cell && Object.hasOwn(round.state,id) && !previews.has(id),step);
    assert.ok(Number.isInteger(place.x) && Number.isInteger(place.y),step);
    assert.equal(typeof place.turned,'boolean',step);
    if (place.turned) {
      const turn = moveBook(level,round,id,{turned:true});
      assert.ifError(turn.error);
      round = turn.round;
    }
    const target = snap(level,round.state,id,cell,place.x,place.y,place.turned,0);
    assert.deepEqual(target,place,step);
    const move = moveBook(level,round,id,target);
    assert.ifError(move.error);
    round = move.round;
    assert.equal(boardError(level,round.state),'',step);
    assert.equal(round.finished,i === moves.length-1,step);
    result = move.rating;
    previews.set(id,{x:cell.x+place.x,y:cell.y+place.y,turned:place.turned});
  }
  const bonuses = level.cells.flatMap(cell => (cell.decor ?? [])
    .filter(d => d.bonusBook)
    .map(d => ({book:level.books.find(b => b.id === d.bonusBook).title,decor:d.name})));
  assert.deepEqual(result,{stars:3,mixed:0,split:0,unordered:0,bonuses},level.id);
  const books = level.books.map(b => ({...b,preview:previews.get(b.id)}));
  const restored = restorePlan({...level,books});
  assert.deepEqual(restored.skipped,[],level.id);
  assert.deepEqual(restored.state,round.state,level.id);
  const byId = (a,b) => a.id.localeCompare(b.id);
  assert.deepEqual(restored.moves.sort(byId),[...moves].sort(byId),level.id);
  return result;
}

test('З порожніх шаф до 150 зірок і всіх 83 бонусів, з відновленням у редакторі', () => {
  const progress = Object.create(null);
  for (const level of campaign) progress[level.id] = bestResult(null,replay(level));
  assert.deepEqual(progressSummary(campaign.slice(0,30),progress),
    {completed:30,stars:90,bonuses:26,total:26});
  assert.deepEqual(progressSummary(campaign.slice(30),progress),
    {completed:20,stars:60,bonuses:57,total:57});
  assert.deepEqual(progressSummary(campaign,progress),
    {completed:50,stars:150,bonuses:83,total:83});
});
