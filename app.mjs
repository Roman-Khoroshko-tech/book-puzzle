import {validate, dimensions, boardError, snap, rateArrangement} from './engine.mjs';

const byId = id => document.getElementById(id);
const [game,cabinet,tray,status,rotate,undo,restart,next,selector] =
  ['game','cabinet','tray','status','rotate','undo','restart','next','levels'].map(byId);
const shelfArea = byId('shelf-area');
const previousPage = byId('prev-page');
const nextPage = byId('next-page');
let unit = 1, page = 0, pages = [];
const testMode = document.body.hasAttribute('data-level-test');
const key = 'one-more-book-v1';
let progress = {};
if (!testMode) {
  try { progress = JSON.parse(localStorage.getItem(key)) ?? {}; } catch {}
}
if (!progress || typeof progress !== 'object' || Array.isArray(progress)) progress = {};

let levels, index, level, state, selected, history, finished, drag;
const emptyState = () => Object.fromEntries(level.books.map(book => [book.id,{turned:false}]));
// Earlier records still unlock levels.
const bestStars = record => record?.scoring === 'grouping' &&
  [1,2,3].includes(record.stars) ? record.stars : 0;
const unlocked = i => i === 0 || Boolean(progress[levels[i-1].id]);

function renderMenu() {
  selector.replaceChildren(...levels.map((item,i) => {
    const option = new Option('Рівень ' + (i+1),i,i===index,i===index);
    option.disabled = !unlocked(i);
    return option;
  }));
  const best = bestStars(progress[level.id]);
  byId('best').textContent = best ? '★'.repeat(best) : '';
}

function open(i) {
  index = i;
  level = levels[i];
  state = emptyState();
  selected = null;
  page = 0;
  history = [];
  finished = false;
  status.textContent = '';
  status.classList.remove('error');
  next.hidden = true;
  byId('title').textContent = level.title;
  byId('hint').textContent = level.hint;
  renderMenu();
  render();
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
  button.setAttribute('aria-label',[book.title,book.genre,place.turned ? 'горизонтально' : 'вертикально'].filter(Boolean).join(', '));
  button.title = book.title;
  const label = document.createElement('span');
  label.textContent = book.title;
  button.append(label);
  if (!onShelf && book.genre) {
    const genre = document.createElement('small');
    genre.textContent = book.genre;
    button.append(genre);
  }
  return button;
}

function render() {
  const width = Math.max(...level.cells.map(c => c.x+c.w));
  const height = Math.max(...level.cells.map(c => c.y+c.h));
  const largest = Math.max(...level.books.flatMap(book => [book.w,book.h]));
  unit = Math.max(1,Math.min((shelfArea.clientWidth-16)/width,(shelfArea.clientHeight-20)/height,
    (tray.clientWidth-12)/largest,(tray.clientHeight-12)/largest));
  cabinet.style.width = width*unit+16+'px';
  cabinet.style.height = height*unit+16+'px';
  cabinet.replaceChildren();
  for (const cell of level.cells) {
    const shelf = document.createElement('div');
    shelf.className = 'shelf';
    shelf.dataset.cell = cell.id;
    box(shelf,cell,width,height);
    for (const item of cell.decor ?? []) {
      const decor = document.createElement('div');
      decor.className = 'decor';
      decor.textContent = item.icon ?? '◆';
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
  rotate.disabled = finished || !selected;
  undo.disabled = finished || !history.length;
}

function renderBag() {
  tray.replaceChildren();
  const pending = level.books.filter(book => !state[book.id].cell);
  pages = [[]];
  let used = 0;
  for (const book of pending) {
    const width = dimensions(book,state[book.id].turned).w*unit;
    if (used && used+6+width > tray.clientWidth-11.99) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1).push(book);
    used += (used ? 6 : 0)+width;
  }
  page = Math.min(page,pages.length-1);
  for (const book of pages[page]) {
    const place = state[book.id];
    const button = piece(book,place,false);
    sizeBook(button,book,place.turned);
    tray.append(button);
  }
  byId('paging').hidden = pages.length === 1;
  previousPage.disabled = page === 0;
  nextPage.disabled = page === pages.length-1;
  byId('count').textContent = level.books.length-pending.length+' / '+level.books.length+
    (pages.length > 1 ? ' · '+(page+1)+'/'+pages.length : '');
}

function sizeBook(element,book,turned) {
  const size = dimensions(book,turned);
  element.style.width = size.w*unit+'px';
  element.style.height = size.h*unit+'px';
  return size;
}

previousPage.addEventListener('click',() => { page--; renderBag(); });
nextPage.addEventListener('click',() => { page++; renderBag(); });
new ResizeObserver(() => { if (level && !drag) render(); }).observe(shelfArea);

function feedback(message,error=false) {
  status.textContent = message;
  status.classList.toggle('error',error);
}

function commit(id,place) {
  const previous = state[id];
  if (previous.cell === place.cell && previous.x === place.x && previous.y === place.y &&
      previous.turned === place.turned) return feedback('');
  const candidate = {...state,[id]:place};
  const error = boardError(level,candidate);
  if (error) return feedback(error,true);
  history.push(state);
  state = candidate;
  selected = id;
  if (level.books.every(book => state[book.id].cell)) finish();
  else feedback('');
  render();
}

function finish() {
  finished = true;
  const {stars,mixed,split,unordered,bonuses} = rateArrangement(level,state);
  if (stars > bestStars(progress[level.id])) {
    progress[level.id] = {stars,scoring:'grouping'};
    if (!testMode) {
      try { localStorage.setItem(key,JSON.stringify(progress)); } catch {}
    }
  }
  const details = [];
  if (mixed) details.push('Жанри змішані');
  if (split) details.push('Книжки одного жанру на різних полицях');
  if (unordered) details.push('Серій поза порядком: ' + unordered);
  for (const {book,decor} of bonuses) details.push('Бонус: «' + book + '» поруч із фігуркою «' + decor + '»');
  feedback(['Рівень пройдено! ' + '★'.repeat(stars) + '☆'.repeat(3-stars),...details].join(' · '));
  next.hidden = index === levels.length-1;
  renderMenu();
}

function selectBook(id) {
  selected = id;
  const book = level.books.find(item => item.id === id);
  feedback([book.title,book.genre].filter(Boolean).join(' · '));
  game.querySelectorAll('[data-book]').forEach(button =>
    button.setAttribute('aria-pressed',String(button.dataset.book === id)));
  rotate.disabled = false;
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
  return {shelf,cell,place};
}

function placeAt(id,element,x,y,anchor,turned=state[id].turned) {
  const target = targetAt(id,element,x,y,anchor,turned);
  if (target?.place) commit(id,target.place);
  else if (element?.closest('#tray') || (!state[id].cell && turned !== state[id].turned)) {
    commit(id,{turned});
    if (target) feedback('Поруч немає місця з повною опорою.',true);
  } else if (target) feedback('Поруч немає місця з повною опорою.',true);
}

const pointAt = event => ({x:event.clientX,y:event.clientY});
const angle = (a,b) => Math.atan2(b.y-a.y,b.x-a.x);

function preview() {
  cabinet.querySelector('.ghost')?.remove();
  const {id,point,anchor,turned} = drag;
  const book = level.books.find(item => item.id === id);
  if (!drag.floating) {
    drag.floating = piece(book,{turned},false);
    drag.floating.classList.add('carried');
    drag.floating.tabIndex = -1;
    drag.floating.setAttribute('aria-hidden','true');
    game.append(drag.floating);
    drag.source.classList.add('in-hand');
  }
  const floating = drag.floating;
  floating.classList.toggle('turned',turned);
  const size = sizeBook(floating,book,turned);
  floating.style.left = point.x-size.w*unit*anchor.x+'px';
  floating.style.top = point.y-size.h*unit*anchor.y+'px';
  const under = document.elementFromPoint(point.x,point.y);
  const target = targetAt(id,under,point.x,point.y,anchor,turned);
  if (!target?.place) return;
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  box(ghost,{...target.place,...size},target.cell.w,target.cell.h);
  target.shelf.append(ghost);
}

let ignoreClick = false;
game.addEventListener('pointerdown',event => {
  if (finished) return;
  const point = pointAt(event);
  if (drag) {
    if (!drag.touch || event.pointerType !== 'touch' || drag.second || event.pointerId === drag.pointer) return;
    drag.second = {...point,id:event.pointerId};
    drag.angle = angle(drag.point,drag.second);
    drag.moved = true;
    game.setPointerCapture(event.pointerId);
    preview();
    return;
  }
  const button = event.target.closest('[data-book]');
  if (!button || event.button !== 0) return;
  const rect = button.getBoundingClientRect();
  const anchor = {x:(point.x-rect.left)/rect.width,y:(point.y-rect.top)/rect.height};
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
      drag.turned = !drag.turned;
      drag.angle += Math.sign(delta)*Math.PI/2;
      const {x,y} = drag.anchor;
      drag.anchor = delta > 0 ? {x:1-y,y:x} : {x:y,y:1-x};
    }
  }
  preview();
});

function endDrag(event) {
  if (!drag) return;
  if (drag.second?.id === event.pointerId) {
    drag.second = null;
    return;
  }
  if (drag.pointer !== event.pointerId) return;
  const action = drag;
  drag = null;
  action.floating?.remove();
  action.source.classList.remove('in-hand');
  cabinet.querySelector('.ghost')?.remove();
  if (event.type === 'pointercancel' || !action.moved) return;
  ignoreClick = true;
  setTimeout(() => { ignoreClick = false; },0);
  selectBook(action.id);
  placeAt(action.id,document.elementFromPoint(event.clientX,event.clientY),event.clientX,event.clientY,
    action.anchor,action.turned);
}
game.addEventListener('pointerup',endDrag);
game.addEventListener('pointercancel',endDrag);
game.addEventListener('click',event => {
  if (finished || ignoreClick) return;
  const book = event.target.closest('[data-book]');
  if (book) {
    selectBook(book.dataset.book);
  } else if (selected && (event.target.closest('[data-cell]') || event.target.closest('#tray'))) {
    placeAt(selected,event.target,event.clientX,event.clientY);
  }
});
rotate.addEventListener('click',() => {
  if (!selected || finished) return;
  const previous = state[selected];
  const turned = !previous.turned;
  if (!previous.cell) return commit(selected,{turned});
  const cell = level.cells.find(item => item.id === previous.cell);
  const book = level.books.find(item => item.id === selected);
  const oldSize = dimensions(book,previous.turned);
  const newSize = dimensions(book,turned);
  const place = snap(level,state,selected,cell,previous.x+(oldSize.w-newSize.w)/2,
    previous.y+oldSize.h-newSize.h,turned);
  if (place) commit(selected,place);
  else feedback('Для повороту тут бракує місця або опори.',true);
});
undo.addEventListener('click',() => {
  if (!history.length || finished) return;
  state = history.pop();
  feedback('');
  render();
});
restart.addEventListener('click',() => open(index));
const dialogue = byId('dialogue');
next.addEventListener('click',() => {
  if (!level.dialogue?.length) return open(index+1);
  const lines = level.dialogue.map(line => {
    const paragraph = document.createElement('p');
    const speaker = document.createElement('strong');
    speaker.textContent = line.speaker;
    paragraph.append(speaker,' – '+line.text);
    return paragraph;
  });
  byId('dialogue-lines').replaceChildren(...lines);
  dialogue.showModal();
});
byId('dialogue-next').addEventListener('click',() => {
  dialogue.close();
  open(index+1);
});
selector.addEventListener('change',() => open(Number(selector.value)));

try {
  const embedded = byId('level-data');
  const data = embedded ? JSON.parse(embedded.textContent) : await fetch('./levels.json').then(response => {
    if (!response.ok) throw new Error('Не вдалося завантажити рівні.');
    return response.json();
  });
  levels = validate(data);
  let first = 0;
  while (first < levels.length-1 && progress[levels[first].id]) first++;
  open(first);
} catch (error) {
  byId('title').textContent = 'Гра не завантажилася';
  feedback(error.message,true);
  restart.disabled = true;
}
