import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate,snap,boardError,rateArrangement} from './engine.mjs';
import {newRound,moveBook,undoMove,restoreRound,readProgress,mergeProgress,bestResult,progressSummary} from './session.mjs';

const levels = validate(JSON.parse(readFileSync(new URL('levels.json',import.meta.url))));
const [first] = levels;
const place = (x,y,turned=false,cell='top') => ({cell,x,y,turned});

test('Поворот, повернення, відхилений хід, скасування, завершення і повторна гра',() => {
  const initial = newRound(first);
  const rotated = moveBook(first,initial,'e',{turned:true}).round;
  assert.equal(rotated.history.length,1);
  assert.equal(rotated.state.e.turned,true);
  let round = moveBook(first,rotated,'a',place(0,3)).round;
  const taken = moveBook(first,round,'a',{turned:false}).round;
  assert.deepEqual(taken.state,rotated.state);
  assert.deepEqual(undoMove(taken),round);
  const blocked = moveBook(first,round,'b',place(1,3));
  assert.ok(blocked.error);
  assert.equal(blocked.round,round);
  for (const [i,id] of ['b','c','d'].entries())
    round = moveBook(first,round,id,place((i+1)*3,3)).round;
  const last = moveBook(first,round,'e',place(0,0,true));
  assert.equal(last.rating.stars,3);
  assert.equal(last.round.finished,true);
  assert.equal(undoMove(last.round),last.round);
  assert.deepEqual(initial,newRound(first));
});

test('Прив’язка до найближчої позиції, межа радіуса та рівні відстані',() => {
  const {state} = newRound(first);
  const cell = first.cells[0];
  assert.deepEqual(snap(first,state,'a',cell,2.5,3,false),place(2,3));
  assert.deepEqual(snap(first,state,'a',cell,0,0,false),place(0,3));
  assert.equal(snap(first,state,'a',cell,0,-.01,false),null);
  assert.equal(snap(first,state,'?',cell,1,3,false),null);
  assert.equal(snap(first,state,'a',undefined,1,3,false),null);
  for (const p of [place(-1,3),place(10,3),place(.1,3),place(0,3,false,'?'),place(0,3,1)])
    assert.ok(boardError(first,{...state,a:p}));
});

test('Окремі штрафи, їх сума, мінімальна оцінка й порядок томів',() => {
  const level = {cells:[{id:'top'},{id:'low'}],books:[
    {id:'a',w:2,h:3,genre:'Казки',series:'Сни',volume:1},
    {id:'b',w:2,h:3,genre:'Казки',series:'Сни',volume:2},
    {id:'c',w:2,h:3,genre:'Вірші'}
  ]};
  const state = {a:place(0,0),b:place(2,0),c:place(0,0,false,'low')};
  const score = () => rateArrangement(level,state);
  assert.equal(score().stars,3);
  state.c = place(4,0);
  assert.deepEqual(score(),{mixed:1,split:0,unordered:0,stars:2,bonuses:[]});
  state.b = place(0,0,false,'low');
  assert.deepEqual(score(),{mixed:1,split:1,unordered:0,stars:1,bonuses:[]});
  delete level.books[2].genre;
  assert.deepEqual(score(),{mixed:0,split:1,unordered:0,stars:2,bonuses:[]});
  level.seriesOrder = ['Сни'];
  assert.equal(score().stars,1);
  state.a = place(3,0);
  for (const p of [place(0,0),place(5,1),place(5,1,true)]) {
    state.b = p;
    assert.deepEqual(score(),{mixed:0,split:0,unordered:1,stars:2,bonuses:[]});
  }
  state.b = place(7,0);
  assert.equal(score().stars,3);
});

test('Збереження не приймає успадковані властивості, сторонні ID чи пошкоджені дані',() => {
  const list = [{...first,id:'constructor'},first,levels[4]];
  for (const raw of [null,[],{},true,{first:1},{first:{stars:3}},{first:{scoring:'grouping',stars:4}}])
    assert.deepEqual(Object.keys(readProgress(list,raw)),[]);
  const saved = readProgress(list,{first:true,collection:{scoring:'grouping',stars:2,bonuses:1},fake:true});
  assert.equal(saved.constructor,undefined);
  assert.equal(saved.first,true);
  assert.deepEqual(progressSummary(list,saved),{completed:2,stars:2,bonuses:1,total:1});
  const better = bestResult(saved.collection,{stars:3,bonuses:[]});
  assert.deepEqual(bestResult(better,{stars:1,bonuses:[]}),{stars:3,scoring:'grouping',bonuses:1});
  const tab = readProgress(list,{collection:{stars:3,scoring:'grouping'}});
  mergeProgress(tab,saved);
  assert.deepEqual(progressSummary(list,tab),{completed:2,stars:3,bonuses:1,total:1});
});

test('Відновлення з історією відхиляє пошкоджені позиції і невідомі книги',() => {
  const round = moveBook(first,newRound(first),'a',place(0,3)).round;
  const saved = {id:first.id,...structuredClone(round)};
  assert.deepEqual(restoreRound(first,saved),round);
  assert.equal(restoreRound(first,{...saved,id:'other'}),null);
  assert.equal(restoreRound(first,{...saved,state:{...saved.state,x:{turned:false}}}),null);
  saved.history[0].b = place(0,3,false,'other');
  assert.equal(restoreRound(first,saved),null);
  assert.equal(moveBook(first,round,'?',place(0,3)).round,round);
});
