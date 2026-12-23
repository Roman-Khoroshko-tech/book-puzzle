import {drawCabinet} from './cabinet.mjs';
import {bindCover} from './bindings.mjs';
import {turnOrigin,animateTurn} from './motion.mjs';
import {FIELD, layout, displaySizes, validate, dimensions, snap, overlap, rateArrangement, restorePlan} from './engine.mjs';
import {progressKey,roundKey,newRound,moveBook,undoMove,restoreRound,readProgress,mergeProgress,bestResult,progressSummary,bonusTargets} from './session.mjs';

const byId = id => document.getElementById(id);
const [game,cabinet,tray,status,rotate,undo,restart,next,selector] =
  ['game','cabinet','tray','status','rotate','undo','restart','next','levels'].map(byId);
status.dataset.tip = game.querySelector('.tip').textContent;
const previousPage = byId('prev-page');
const nextPage = byId('next-page');
let unit = 1, trayUnit = 1, page = 0, pages = [];
const testMode = document.body.hasAttribute('data-level-test');
const workspace = testMode && document.body.dataset.arrange;
const notifyEditor = (action,details={}) => parent.postMessage({workspace,action,...details},'*');
if (workspace) {
  status.dataset.tip = 'Перетягни книгу або вибери її й торкнися полиці.';
  undo.textContent = '↓ У сумку';
  restart.textContent = 'Усі в сумку';
  document.addEventListener('keydown',event => {
    if (!(event.ctrlKey || event.metaKey) || !['KeyZ','KeyY'].includes(event.code)) return;
    event.preventDefault();
    notifyEditor(event.shiftKey || event.code==='KeyY' ? 'redo' : 'undo');
  });
}
const home = byId('home'), result = byId('result'), map = byId('map');
let levels, index, level, state, selected, history, finished, drag;
let progress = Object.create(null);
const round = () => ({state,history,finished});
const unlocked = i => i === 0 || Boolean(progress[levels[i-1].id]);
const starText = n => '★'.repeat(n)+'☆'.repeat(3-n);

function storageWarning() {
  byId('storage-warning').textContent = 'Збереження недоступне. Прогрес залишиться в цій вкладці.';
  byId('storage-warning').hidden = false;
}

function readSaved(key) {
  if (testMode) return null;
  let raw;
  try { raw = localStorage.getItem(key); } catch { storageWarning(); }
  try { return JSON.parse(raw); } catch { return null; }
}

function saveRound() {
  if (testMode) return;
  try {
    if (finished || !history.length) {
      if (readSaved(roundKey)?.id === level.id) localStorage.removeItem(roundKey);
    }
    else localStorage.setItem(roundKey,JSON.stringify({id:level.id,state,history}));
  } catch { storageWarning(); }
}

function renderMenu() {
  selector.replaceChildren(...levels.map((item,i) => {
    const option = new Option('Рівень ' + (i+1),i,i===index,i===index);
    option.disabled = !unlocked(i);
    return option;
  }));
  const best = progress[level.id]?.stars;
  byId('best').textContent = best ? '★'.repeat(best) : '';
  const {completed,stars,bonuses,total} = progressSummary(levels,progress);
  byId('progress').textContent = 'Пройдено '+completed+'/'+levels.length+'　★ '+stars+'/'+(levels.length*3)+
    (total ? '　◆ '+bonuses+'/'+total : '');
  byId('start').textContent = history.length || completed ? 'Продовжити · '+(index+1) : 'Грати';
}

function showMap() {
  byId('level-list').replaceChildren(...levels.map((item,i) => {
    const card = document.createElement('button');
    const number = document.createElement('b'), score = document.createElement('small');
    const record = progress[item.id];
    const count = bonusTargets(item).length;
    card.className = 'level-card';
    card.disabled = !unlocked(i);
    number.textContent = i+1;
    score.textContent = card.disabled ? '🔒' : starText(record?.stars ?? 0);
    card.append(number,score);
    if (index === i) card.setAttribute('aria-current','true');
    if (count && record?.bonuses === count) card.classList.add('bonus');
    card.title = (i+1)+' · '+item.title+(count ? ' · Бонуси '+(record?.bonuses ?? 0)+'/'+count : '');
    card.setAttribute('aria-label',card.title+(card.disabled ? ' · Закрито' : ' · Зірок '+(record?.stars ?? 0)));
    card.onclick = () => {
      map.close();
      home.close();
      result.close();
      if (i !== index || finished) open(i);
    };
    return card;
  }));
  map.showModal();
  map.querySelector('[aria-current]')?.focus({preventScroll:false});
}

byId('start').onclick = () => home.close();
byId('choose-level').onclick = byId('result-map').onclick = showMap;
byId('help').onclick = () => byId('rules').showModal();
byId('home-button').onclick = () => {
  renderMenu();
  home.showModal();
};
byId('retry').onclick = () => open(index);
byId('home-button').hidden = byId('result-map').hidden = testMode;
result.addEventListener('cancel',event => {
  event.preventDefault();
  if (testMode) open(index);
  else showMap();
});

function open(i,saved=null) {
  if (!unlocked(i)) return;
  cancelDrag();
  result.close();
  if (level && level !== levels[i] && !saved && !testMode) {
    const previous = readSaved(roundKey);
    if (previous?.id === levels[i].id) saved = restoreRound(levels[i],previous);
  }
  index = i;
  level = levels[i];
  ({state,history,finished} = saved ?? newRound(level));
  selected = null;
  page = 0;
  feedback('');
  if (!saved) saveRound();
  byId('title').textContent = level.title;
  byId('hint').textContent = level.hint;
  renderMenu();
  if (workspace) {
    const plan = restorePlan(level);
    state = plan.state;
    if (plan.skipped.length) feedback('Позиції без місця чи опори показано в сумці. Макет збережено.',true);
    else showRating();
  }
  render();
}

function showRating() {
  if (!level.books.every(b => state[b.id].cell)) return;
  if (document.body.hasAttribute('data-incomplete')) return feedback('Усі книги на місці. Для оцінки виправ помилки рівня.');
  const {stars,bonuses} = rateArrangement(level,state);
  feedback('Усі книги на місці · '+'★'.repeat(stars)+'☆'.repeat(3-stars)+' · Бонусів – '+bonuses.length);
}

const box = (element,r,w,h) => {
  element.style.left = 100*r.x/w + '%';
  element.style.top = 100*r.y/h + '%';
  element.style.width = 100*r.w/w + '%';
  element.style.height = 100*r.h/h + '%';
};

function piece(book,place,onShelf) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'book' + (onShelf ? ' shelved' : ' loose') + (place.turned ? ' turned' : '');
  button.dataset.book = book.id;
  button.style.setProperty('--book',book.color);
  button.setAttribute('aria-pressed',String(book.id === selected));
  button.setAttribute('aria-label',[bookInfo(book),place.turned ? 'горизонтально' : 'вертикально'].filter(Boolean).join(', '));
  button.title = bookInfo(book);
  button.dataset.genre = book.genre ?? '';
  if (book.volume) button.dataset.volume = book.volume;
  bindCover(button,book);
  return button;
}

const furniture = document.createElement('canvas');
furniture.setAttribute('aria-hidden','true');
let paintedLevel, paintedStep;

function render() {
  const screen = layout(byId('viewport').clientWidth,byId('viewport').clientHeight);
  if (workspace) {
    screen.desktop = screen.wide = false;
    screen.shortWide = false;
    screen.w = byId('viewport').clientWidth;
    screen.h = byId('viewport').clientHeight;
    screen.header = screen.info = 0;
    screen.gap = 5;
    screen.feedback = 34;
    screen.bag = Math.max(185,Math.round(screen.h*.41));
    screen.shelfW = Math.floor(screen.w*.92);
    screen.shelfH = screen.h-screen.bag-screen.feedback-30;
  }
  // Карниз і ніжки виступають за рамку. У редакторі заголовок сумки нижчий на 14 px.
  const {w:width,h:height,unit:step,trayUnit:bagStep} = displaySizes(level,{
    ...screen,shelfH:screen.shelfH-12,bag:screen.bag+(workspace?14:0)
  });
  unit = step;
  trayUnit = bagStep;
  // На широких екранах залишаємо разом невеликі набори, якщо вистачає місця.
  if (screen.desktop && level.books.length<=6) {
    const total = level.books.reduce((sum,b)=>sum+b.w,0);
    trayUnit = Math.min(bagStep,(screen.w*.44-42-6*level.books.length)/total);
  }
  for (const [key,value] of Object.entries(screen)) if (typeof value === 'number') game.style.setProperty('--'+key,value+'px');
  game.classList.toggle('desktop',Boolean(screen.desktop));
  game.classList.toggle('wide',Boolean(screen.wide));
  game.classList.toggle('short-wide',Boolean(screen.shortWide));
  cabinet.style.setProperty('--step',unit+'px');
  cabinet.style.borderWidth = FIELD.frame+'px';
  cabinet.style.width = width*unit+2*FIELD.frame+'px';
  cabinet.style.height = height*unit+2*FIELD.frame+'px';
  if (paintedLevel !== level || paintedStep !== unit) {
    drawCabinet(furniture,level,width,height,unit);
    paintedLevel = level;
    paintedStep = unit;
  }
  cabinet.replaceChildren(furniture);
  for (const cell of level.cells) {
    const shelf = document.createElement('div');
    shelf.className = 'shelf';
    shelf.dataset.cell = cell.id;
    box(shelf,cell,width,height);
    if (cell.parts) {
      shelf.classList.add('compound');
      for (const rect of cell.parts) {
        const part = document.createElement('div');
        part.className = 'shelf segment';
        box(part,rect,cell.w,cell.h);
        shelf.append(part);
      }
    }
    for (const item of cell.decor ?? []) {
      const decor = document.createElement('div');
      decor.className = 'decor';
      decor.textContent = item.icon ?? '◆';
      decor.dataset.icon = item.icon ?? '';
      if (item.bonusBook) {
        decor.classList.add('target');
        decor.dataset.for = item.bonusBook;
        decor.classList.toggle('lit',item.bonusBook === selected);
      }
      if (item.name) decor.setAttribute('aria-label',item.name);
      box(decor,item,cell.w,cell.h);
      shelf.append(decor);
    }
    for (const book of level.books.filter(book => state[book.id].cell === cell.id)) {
      const place = state[book.id];
      const button = piece(book,place,true);
      box(button,{...place,...dimensions(book,place.turned)},cell.w,cell.h);
      shelf.append(button);
    }
    cabinet.append(shelf);
  }
  renderBag();
  highlightTargets(selected);
  rotate.disabled = finished || !selected;
  undo.disabled = workspace ? !state[selected]?.cell : finished || !history.length;
}

function renderBag() {
  tray.replaceChildren();
  const pending = level.books.filter(book => !state[book.id].cell);
  pages = [[]];
  let used = 0;
  for (const book of pending) {
    const width = Math.max(FIELD.small,dimensions(book,state[book.id].turned).w*trayUnit);
    if (used && used+6+width > tray.clientWidth-11.99) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1).push(book);
    used += (used ? 6 : 0)+width;
  }
  page = Math.min(page,pages.length-1);
  if (selected && !state[selected]?.cell) {
    const activePage = pages.findIndex(items => items.some(b => b.id === selected));
    if (activePage >= 0) page = activePage;
  }
  for (const book of pages[page]) {
    const place = state[book.id];
    const button = piece(book,place,false);
    const size = sizeBook(button,book,place.turned,trayUnit);
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.style.width = Math.max(FIELD.small,size.w*trayUnit)+'px';
    slot.append(button);
    tray.append(slot);
  }
  byId('paging').hidden = pages.length === 1;
  previousPage.disabled = page === 0;
  nextPage.disabled = page === pages.length-1;
  byId('count').textContent = level.books.length-pending.length+' / '+level.books.length+
    (pages.length > 1 ? ' · '+(page+1)+'/'+pages.length : '');
}

function sizeBook(element,book,turned,step=unit) {
  const size = dimensions(book,turned);
  element.style.width = size.w*step+'px';
  element.style.height = size.h*step+'px';
  return size;
}

function turnPage(delta) {
  if (drag) return;
  if (selected && !state[selected].cell) {
    selected = null;
    highlightTargets(null);
    rotate.disabled = true;
    feedback('');
  }
  page += delta;
  renderBag();
  highlightTargets(selected);
}
previousPage.addEventListener('click',() => turnPage(-1));
nextPage.addEventListener('click',() => turnPage(1));
new ResizeObserver(() => {
  if (!level) return;
  cancelDrag();
  render();
}).observe(byId('viewport'));

function feedback(message,error=false) {
  status.textContent = message;
  status.classList.toggle('error',error);
}

function commit(id,place,origin=null) {
  const action = moveBook(level,round(),id,place,Boolean(workspace));
  if (action.error) return feedback(action.error,true);
  if (state === action.round.state) return feedback('');
  ({state,history,finished} = action.round);
  selected = id;
  feedback('');
  if (workspace) {
    notifyEditor('move',{id,place});
    showRating();
  } else {
    if (action.rating) finish(action.rating);
    saveRound();
  }
  if (!finished && !place.cell) feedback(bookInfo(level.books.find(b => b.id === id)));
  render();
  if (origin) animateTurn(game.querySelector('.book[aria-pressed=true]'),origin,place.turned ? 1 : -1);
  else if (place.cell && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    cabinet.querySelector('[aria-pressed=true]')?.animate([
      {transform:'translateY(-4px)'},{transform:'translateY(1px)'},{transform:'translateY(0)'}
    ],{duration:180,easing:'ease-out'});
  }
}

function finish(rating) {
  const {stars,mixed,split,unordered,bonuses} = rating;
  progress[level.id] = bestResult(progress[level.id],rating);
  if (!testMode) {
    mergeProgress(progress,readProgress(levels,readSaved(progressKey)));
    try { localStorage.setItem(progressKey,JSON.stringify(progress)); } catch { storageWarning(); }
  }
  renderMenu();
  const last = index === levels.length-1;
  byId('result-title').textContent = last && !testMode ? 'Бібліотеку зібрано!' : 'Рівень пройдено!';
  byId('result-stars').textContent = starText(stars);
  const details = [];
  if (stars === 3) details.push('Кожна книжка на своєму місці!');
  if (mixed) details.push('Полиць зі змішаними жанрами — '+mixed+'. Розділи жанри.');
  if (split) details.push('Жанрів на різних полицях — '+split+'. Збери кожен на одній.');
  if (unordered) details.push('Серій із порушенням порядку — '+unordered+'. Постав томи вертикально в ряд за номерами зліва направо.');
  for (const {book,decor} of bonuses) details.push('◆ Бонус за сусідство «'+book+'» і «'+decor+'».');
  if (bonuses.length < bonusTargets(level).length)
    details.push('Спробуй розмістити тематичну книжку збоку від декору.');
  if (last && !testMode) details.push(byId('progress').textContent);
  if (!byId('storage-warning').hidden) details.push(byId('storage-warning').textContent);
  byId('details').replaceChildren(...details.map(text => {
    const p = document.createElement('p');
    p.textContent = text;
    return p;
  }));
  next.hidden = last && testMode;
  next.textContent = !last ? 'Далі →' : 'До меню';
  result.showModal();
}

function bookInfo(book,turned=state[book.id].turned) {
  const targets = bonusTargets(level).filter(d => d.bonusBook === book.id);
  const {w,h} = dimensions(book,turned);
  return [book.title,w+' × '+h,book.genre,book.series && book.volume && !book.title.endsWith(' · '+book.volume)
    ? book.series+' · том '+book.volume : null,...targets.map(d => '◆ поруч із «'+d.name+'»')].filter(Boolean).join(' · ');
}

function highlightTargets(id) {
  const genre = level.books.find(b => b.id === id)?.genre;
  cabinet.classList.toggle('aiming',Boolean(id));
  game.querySelectorAll('[data-book]').forEach(el =>
    el.classList.toggle('related',Boolean(genre) && el.dataset.genre === genre && el.dataset.book !== id));
  cabinet.querySelectorAll('.target').forEach(el => el.classList.toggle('lit',el.dataset.for === id));
}

function selectBook(id) {
  selected = id;
  if (workspace) notifyEditor('select',{id});
  const book = level.books.find(item => item.id === id);
  feedback(bookInfo(book));
  highlightTargets(id);
  game.querySelectorAll('[data-book]').forEach(button =>
    button.setAttribute('aria-pressed',String(button.dataset.book === id)));
  rotate.disabled = false;
  if (workspace) undo.disabled = !state[id].cell;
}

function targetAt(id,element,clientX,clientY,anchor={x:.5,y:.5},turned=state[id].turned) {
  const shelf = element?.closest('[data-cell]');
  if (!shelf) return null;
  const cell = level.cells.find(c => c.id === shelf.dataset.cell);
  const rect = shelf.getBoundingClientRect();
  const size = dimensions(level.books.find(book => book.id === id),turned);
  const x = (clientX-rect.left)/rect.width*cell.w-size.w*anchor.x;
  const y = (clientY-rect.top)/rect.height*cell.h-size.h*anchor.y;
  const place = snap(level,state,id,cell,x,y,turned);
  const rectOnGrid = {x:Math.round(x),y:Math.round(y),...size};
  const blocked = place ? -1 : (cell.decor ?? []).findIndex(item=>overlap(rectOnGrid,item));
  return {shelf,cell,place,obstacle:blocked<0 ? null : shelf.querySelectorAll('.decor')[blocked]};
}

const decorWarning = 'Ці клітинки займає декор.';

function placeAt(id,element,x,y,anchor,turned=state[id].turned) {
  const target = targetAt(id,element,x,y,anchor,turned);
  if (target?.place) return commit(id,target.place);
  if (element?.closest('#tray') || (!state[id].cell && turned !== state[id].turned)) {
    commit(id,{turned});
  }
  if (target) feedback(target.obstacle ? decorWarning : 'Бракує місця або опори під половиною книги.',true);
}

const pointAt = event => ({x:event.clientX,y:event.clientY});
const angle = (a,b) => Math.atan2(b.y-a.y,b.x-a.x);

let pendingFrame;
function preview() {
  pendingFrame = null;
  if (!drag) return;
  const {id,point,anchor,turned} = drag;
  const book = level.books.find(item => item.id === id);
  if (!drag.floating) {
    drag.previousFeedback = [status.textContent,status.classList.contains('error')];
    highlightTargets(id);
    drag.floating = piece(book,{turned},false);
    drag.floating.classList.add('carried');
    drag.floating.tabIndex = -1;
    drag.floating.setAttribute('aria-hidden','true');
    game.append(drag.floating);
    drag.source.classList.add('in-hand');
  }
  const floating = drag.floating;
  const turning = drag.shownTurn !== undefined && drag.shownTurn !== turned;
  const fromBook = turning && turnOrigin(floating);
  const fromGhost = turning && turnOrigin(drag.ghost);
  floating.classList.toggle('turned',turned);
  const size = sizeBook(floating,book,turned);
  floating.style.left = point.x-size.w*unit*anchor.x+'px';
  floating.style.top = point.y-size.h*unit*anchor.y+'px';
  animateTurn(floating,fromBook,drag.direction);
  const under = document.elementFromPoint(point.x,point.y);
  const target = targetAt(id,under,point.x,point.y,anchor,turned);
  floating.classList.toggle('valid',Boolean(target?.place));
  const obstacle = target?.obstacle;
  if (drag.obstacle !== obstacle || drag.shownTurn !== turned) {
    drag.obstacle?.classList.remove('blocked');
    obstacle?.classList.add('blocked');
    floating.classList.toggle('blocked',Boolean(obstacle));
    feedback(obstacle ? decorWarning : bookInfo(book,turned),Boolean(obstacle));
    drag.obstacle = obstacle;
    drag.shownTurn = turned;
  }
  if (!target?.place) return drag.ghost?.remove();
  const ghost = drag.ghost ??= document.createElement('div');
  ghost.className = 'ghost';
  box(ghost,{...target.place,...size},target.cell.w,target.cell.h);
  if (ghost.parentNode !== target.shelf) target.shelf.append(ghost);
  animateTurn(ghost,fromGhost,drag.direction);
}

let ignoreClick = false, shelfTap = null;
game.addEventListener('pointerdown',event => {
  shelfTap = null;
  if (finished) return;
  const point = pointAt(event);
  if (drag) {
    if (!drag.touch || event.pointerType !== 'touch' || drag.second || event.pointerId === drag.pointer) return;
    drag.second = {...point,id:event.pointerId};
    drag.angle = angle(drag.point,drag.second);
    drag.moved = true;
    game.setPointerCapture(event.pointerId);
    pendingFrame ??= requestAnimationFrame(preview);
    return;
  }
  // На вузькій вільній смузі Chrome може змістити click до сусідньої книги.
  // Для розміщення беремо фактичну точку дотику до полиці.
  if (selected && event.pointerType === 'touch') {
    const under = document.elementFromPoint(point.x,point.y);
    if (under?.closest('[data-cell]') && !under.closest('[data-book]')) {
      shelfTap = {under,point};
      return;
    }
  }
  const button = event.target.closest('[data-book]');
  if (!button || event.button !== 0) return;
  const rect = button.getBoundingClientRect();
  const clamp = n => Math.max(0,Math.min(1,n));
  const anchor = {x:clamp((point.x-rect.left)/rect.width),y:clamp((point.y-rect.top)/rect.height)};
  const id = button.dataset.book;
  drag = {id,source:button,pointer:event.pointerId,point,origin:point,anchor,
    turned:state[id].turned,touch:event.pointerType === 'touch',moved:false};
  button.setPointerCapture(event.pointerId);
});

game.addEventListener('pointermove',event => {
  if (!drag) return;
  const point = pointAt(event);
  if (drag.pointer === event.pointerId) drag.point = point;
  else if (drag.second?.id === event.pointerId) Object.assign(drag.second,point);
  else return;
  if (!drag.moved && Math.hypot(point.x-drag.origin.x,point.y-drag.origin.y) < 6) return;
  drag.moved = true;
  if (drag.second && Math.hypot(drag.second.x-drag.point.x,drag.second.y-drag.point.y) >= 18) {
    const current = angle(drag.point,drag.second);
    const diff = current-drag.angle;
    const delta = Math.atan2(Math.sin(diff),Math.cos(diff));
    if (Math.abs(delta) >= Math.PI*55/180) {
      drag.direction = Math.sign(delta);
      drag.turned = !drag.turned;
      drag.angle += Math.sign(delta)*Math.PI/2;
      const {x,y} = drag.anchor;
      drag.anchor = delta > 0 ? {x:1-y,y:x} : {x:y,y:1-x};
    }
  }
  pendingFrame ??= requestAnimationFrame(preview);
});

function cancelDrag() {
  shelfTap = null;
  if (!drag) return;
  cancelAnimationFrame(pendingFrame);
  pendingFrame = null;
  drag.floating?.remove();
  drag.obstacle?.classList.remove('blocked');
  drag.ghost?.remove();
  if (drag.previousFeedback) {
    feedback(...drag.previousFeedback);
    highlightTargets(selected);
  }
  drag.source.classList.remove('in-hand');
  drag = null;
}
window.addEventListener('blur',cancelDrag);
document.addEventListener('visibilitychange',cancelDrag);
game.addEventListener('lostpointercapture',event => {
  if (event.pointerId === drag?.pointer || event.pointerId === drag?.second?.id) cancelDrag();
});
function endDrag(event) {
  if (!drag) return;
  if (drag.second?.id === event.pointerId) {
    drag.second = null;
    return;
  }
  if (drag.pointer !== event.pointerId) return;
  const action = drag;
  cancelDrag();
  if (!action.moved) return;
  ignoreClick = true;
  setTimeout(() => { ignoreClick = false; },0);
  selectBook(action.id);
  placeAt(action.id,document.elementFromPoint(event.clientX,event.clientY),event.clientX,event.clientY,
    action.anchor,action.turned);
}
game.addEventListener('pointerup',endDrag);
game.addEventListener('pointercancel',cancelDrag);
game.addEventListener('click',event => {
  const tap = shelfTap;
  shelfTap = null;
  if (finished || ignoreClick) return;
  if (tap && selected && event.detail && cabinet.contains(tap.under))
    return placeAt(selected,tap.under,tap.point.x,tap.point.y);
  const book = event.target.closest('[data-book]');
  if (book) {
    selectBook(book.dataset.book);
  } else if (selected && (event.target.closest('[data-cell]') || event.target.closest('#tray'))) {
    placeAt(selected,event.target,event.clientX,event.clientY);
  }
});
rotate.addEventListener('click',() => {
  if (!selected || finished || drag) return;
  const origin = turnOrigin(game.querySelector('.book[aria-pressed=true]'));
  const previous = state[selected];
  const turned = !previous.turned;
  if (!previous.cell) return commit(selected,{turned},origin);
  const cell = level.cells.find(item => item.id === previous.cell);
  const book = level.books.find(item => item.id === selected);
  const oldSize = dimensions(book,previous.turned);
  const newSize = dimensions(book,turned);
  const place = snap(level,state,selected,cell,previous.x+(oldSize.w-newSize.w)/2,
    previous.y+oldSize.h-newSize.h,turned);
  if (place) commit(selected,place,origin);
  else feedback('Для повороту тут бракує місця або опори.',true);
});
undo.addEventListener('click',() => {
  if (workspace) return commit(selected,{turned:state[selected].turned});
  if (!history.length || finished) return;
  ({state,history,finished} = undoMove(round()));
  selected = null;
  saveRound();
  feedback('');
  render();
});
restart.addEventListener('click',() => {
  if (!workspace) return open(index);
  state = newRound(level).state;
  selected = null;
  page = 0;
  notifyEditor('clear');
  feedback('');
  render();
});
next.addEventListener('click',() => {
  if (index < levels.length-1) return open(index+1);
  open(index);
  byId('start').textContent = 'Зіграти ще раз';
  home.showModal();
});
selector.addEventListener('change',() => open(Number(selector.value)));

try {
  const embedded = byId('level-data');
  const data = embedded ? JSON.parse(embedded.textContent) : await fetch('./levels.json').then(response => {
    if (!response.ok) throw new Error('Не вдалося завантажити рівні.');
    return response.json();
  });
  levels = validate(data,Boolean(workspace));
  progress = readProgress(levels,readSaved(progressKey));
  const saved = readSaved(roundKey);
  const savedIndex = levels.findIndex(l => l.id === saved?.id);
  const restored = savedIndex >= 0 && unlocked(savedIndex) && restoreRound(levels[savedIndex],saved);
  let first = 0;
  while (first < levels.length-1 && progress[levels[first].id]) first++;
  if (restored) open(savedIndex,restored);
  else open(first);
  if (!testMode) home.showModal();
} catch (error) {
  byId('title').textContent = 'Гра не завантажилася';
  feedback(error.message,true);
  restart.disabled = true;
}
