import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {restorePlan,FIELD,layout,displaySizes,validate,issues,snap,boardError,rateArrangement} from './engine.mjs';

const read = name => readFileSync(new URL(name,import.meta.url),'utf8');
const pack = JSON.parse(read('levels.json'));
const first = () => structuredClone(pack.levels[0]);

test('Autonomous builds contain the current campaign and inline modules',() => {
  for (const file of ['editor.html','play.html']) {
    const html = read(file);
    assert.deepEqual(JSON.parse(html.match(/id="(?:editor-levels|level-data)">([\s\S]*?)<\/script>/)[1]),pack);
    assert.doesNotMatch(html,/rel="manifest"|serviceWorker\.register/);
    assert.doesNotMatch(html,/<script[^>]+ src=|^import /m);
    assert.ok(html.includes(read('engine.mjs').replace(/^export /gm,'')));
    assert.ok(html.includes(read(file==='play.html'?'app.mjs':'editor.mjs').replace(/^import[^\n]*\n/gm,'')));
    if (file==='play.html') {
      assert.ok(html.includes(read('session.mjs').replace(/^import[^\n]*\n/gm,'').replace(/^export /gm,'')));
      assert.match(html, /<svg id="ruska"[\s\S]*?<use href="#novel"[\s\S]*?<\/svg>/);
      assert.doesNotMatch(html, /(?:src|href)="\.\/assets\//);
    }
  }
});

test('Six reference solutions, two bonuses and alternative stack',() => {
  const levels = validate(pack);
  const rows = read('docs/BASELINE.md').split('\n').filter(line => line.includes('@') && line.startsWith('|'));
  assert.equal(levels.length,50);
  assert.equal(rows.length,6);
  let moves = 0, bonuses = 0;
  function play(l,columns) {
    const state = Object.fromEntries(l.books.map(b => [b.id,{turned:false}]));
    columns.forEach((column,i) => {
      for (const [,id,x,y,h] of column.matchAll(/([\w-]+)@(\d+),(\d+)(H?)/g)) {
        const cell = l.cells[i];
        const place = snap(l,state,id,cell,+x,+y,!!h,0);
        assert.deepEqual(place,{cell:cell.id,x:+x,y:+y,turned:!!h});
        state[id] = place;
        assert.equal(boardError(l,state),'');
        moves++;
      }
    });
    assert.ok(Object.values(state).every(p => p.cell));
    const rating = rateArrangement(l,state);
    assert.equal(rating.stars,3);
    return rating.bonuses.length;
  }
  rows.forEach((row,i) => {
    const [,id,a,b,count] = row.split('|').map(s => s.trim());
    assert.equal(levels[i].id,id);
    const result = play(levels[i],[a,b]);
    assert.equal(result,+count);
    bonuses += result;
  });
  assert.equal(moves,32);
  assert.equal(bonuses,2);
  assert.equal(play(levels[4],[rows[4].split('|')[2],'clock@0,4H key@0,0H']),0);
});

test('Incomplete values survive draft checks, malformed structures do not',() => {
  const l = first();
  delete l.books[0].w;
  delete l.title;
  const data = {levels:[l]};
  assert.deepEqual(issues(data,true),[]);
  assert.throws(() => validate(data),/first.*книжка 1.* · w /);
  l.books = [];
  l.cells = [];
  assert.deepEqual(issues(data,true),[]);
  for (const bad of [null,{}, {levels:[null]}, {levels:[{...l,books:[null]}]},
    {levels:[{...l,cells:[{id:'c',decor:[null]}]}]}, {levels:[{...l,seriesOrder:'x'}]}]) {
    assert.ok(issues(bad,true).length);
    assert.throws(() => validate(bad));
  }
});

test('Decor reduces area and can split sufficient area into unusable fragments',() => {
  const l = first();
  const data = {levels:[l]};
  l.cells[0].decor = [{x:0,y:0,w:12,h:11}];
  assert.throws(() => validate(data),/площі/);
  assert.deepEqual(issues(data,true),[]);
  l.cells = [{id:'c',x:0,y:0,w:7,h:6,decor:[{x:3,y:0,w:1,h:6}]}];
  l.books = [{...l.books[0],w:4,h:4}];
  assert.equal(issues(data).length,1);
  assert.throws(() => validate(data),/прямокутника/);
  l.books[0].h = 3;
  validate(data);
  l.cells[0].decor[0].x = 0;
  l.books[0].h = 6;
  validate(data);
});

test('Field limits, side contact, corners and stepped shelf support',()=>{
  const l = first();
  const data = {levels:[l]};
  l.books = [{...l.books[0],w:6,h:2}];
  l.cells = [{id:'a',x:0,y:0,w:3,h:5},{id:'b',x:3,y:3,w:3,h:2},
    {id:'corner',x:6,y:5,w:1,h:1}];
  const [joined] = validate(data);
  assert.equal(joined.cells.length,2);
  assert.equal(l.cells.length,3);
  const cell = joined.cells[0];
  const state = {a:{turned:false}};
  assert.deepEqual(snap(joined,state,'a',cell,0,3,false,0),{cell:'a',x:0,y:3,turned:false});
  assert.equal(snap(joined,state,'a',cell,0,1,false,0),null);
  l.cells[1].y = 0;
  const [step] = validate(data);
  assert.equal(boardError(step,{a:{cell:'a',x:0,y:0,turned:false}}),'');
  step.books = [{...l.books[0],w:3}];
  assert.equal(boardError(step,{a:{cell:'a',x:3,y:0,turned:false}}),'');
  l.cells[1].decor = [{x:1,y:0,w:1,h:1}];
  assert.throws(()=>validate(data),/прямокутника/);
  delete l.cells[1].decor;
  l.cells[2].x = FIELD.w;
  assert.throws(()=>validate(data),/межами поля/);
  assert.deepEqual(issues(data,true),[]);
  l.cells[2].x = FIELD.w-1;
  l.cells[2].y = FIELD.h-1;
  validate(data);
});

test('Connected group transforms decor and shares genre, series and bonuses',()=>{
  const l = first();
  l.cells = [{id:'right',x:6,y:1,w:5,h:8,decor:[{x:3,y:0,w:2,h:8,bonusBook:'b',name:'Фігура'}]},
    {id:'left',x:3,y:1,w:3,h:8}];
  l.books = l.books.slice(0,2).map((b,i)=>({...b,genre:'G',series:'S',volume:i+1}));
  l.seriesOrder = ['S'];
  const [joined] = validate({levels:[l]});
  const state = {a:{cell:'right',x:0,y:0,turned:false},b:{cell:'right',x:3,y:0,turned:false}};
  assert.equal(boardError(joined,state),'');
  assert.equal(joined.cells[0].decor[0].x,6);
  const score = rateArrangement(joined,state);
  assert.equal(score.stars,3);
  assert.equal(score.bonuses.length,1);
  state.b.x++;
  assert.match(boardError(joined,state),/місця/);
});

test('Full size cabinet and both book orientations fit each viewport',()=>{
  for (const [w,h] of [...FIELD.phones,[1366,768]]) {
    const screen = layout(w,h);
    const {unit,trayUnit} = displaySizes({cells:[{x:0,y:0,w:FIELD.w,h:FIELD.h}],books:[{w:1,h:24}]},screen);
    assert.ok(unit>0 && trayUnit>0 && screen.w<=w && screen.h<=h);
    assert.ok(unit*FIELD.w+2*FIELD.frame<=screen.shelfW+.01);
    assert.ok(unit*FIELD.h+2*FIELD.frame<=screen.shelfH+.01);
    assert.ok(trayUnit*24<=screen.bag-120+.01);
  }
});

test('Overhang counts supported columns after rotation and removal',()=>{
  const cell = {id:'s',x:0,y:0,w:10,h:6};
  const level = {cells:[cell],books:[{id:'a',w:3,h:4},{id:'b',w:2,h:6},{id:'c',w:1,h:4}]};
  const place = (x,y,turned=false)=>({cell:'s',x,y,turned});
  const state = {a:place(0,2),b:{turned:true},c:{turned:false}};
  const drop = x=>snap(level,state,'b',cell,x,0,true,0);
  assert.deepEqual(drop(0),place(0,0,true));
  assert.equal(drop(1),null);
  state.c = place(6,2);
  assert.deepEqual(drop(1),place(1,0,true));
  state.b = place(1,0,true);
  state.c = {turned:false};
  assert.match(boardError(level,state),/опора/);
  cell.decor = [{x:6,y:2,w:1,h:4}];
  assert.match(boardError(level,state),/опора/);
  level.books[1] = {id:'b',w:5,h:2};
  state.b = place(1,0);
  assert.match(boardError(level,state),/опора/);
  state.b = place(0,0);
  assert.equal(boardError(level,state),'');
});

test('Plan restores shelves from the bottom up and keeps invalid sketches in the bag',()=>{
  const l = first();
  l.books.reverse();
  for (const [i,b] of l.books.entries()) b.preview = i===0 ?
    {x:0,y:0,turned:true} : {x:(i-1)*3,y:3,turned:false};
  const [level] = validate({levels:[l]});
  const {state,skipped} = restorePlan(level);
  assert.deepEqual(skipped,[]);
  assert.equal(state.e.cell,'top');
  assert.equal(boardError(level,state),'');
  level.books[1].preview = {inBag:true,x:0,y:0,turned:true};
  level.books[2].preview.x = 23;
  const partial = restorePlan(level);
  assert.deepEqual(partial.skipped,['c']);
  assert.deepEqual(partial.state.d,{turned:true});
  assert.equal(partial.state.e.cell,'top');
  assert.equal(level.books[2].preview.x,23);
});
