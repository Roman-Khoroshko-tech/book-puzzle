import {validate,issues,FIELD,layout,displaySizes,dimensions,joinCells,boardError,restorePlan,rateArrangement,genreColors} from './engine.mjs';

const get = id => document.getElementById(id);
const embedded = id => JSON.parse(get(id).textContent);
let pack = embedded('editor-levels');
const gameTemplate = embedded('editor-game');
let index = 0;
let selected = null;
let drawerScale = 15;

const grid = get('grid');
const picker = get('levels');
const level = () => pack.levels[index];
const make = (tag,text) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
};
const button = (caption,action) => {
  const el = make('button',caption);
  el.type = 'button';
  el.addEventListener('click',action);
  return el;
};
const newId = (items,prefix) => {
  let suffix = items.length+1;
  while (items.some(item => item.id === prefix+suffix)) suffix++;
  return prefix+suffix;
};
const coordinateFields = [['x','X'],['y','Y'],['w','Ширина'],['h','Висота']];
const boxFields = (obj,bounds=FIELD) => coordinateFields.map(([key,label]) => field(obj,key,label,'number',key === 'w' || key === 'h' ? 1 : 0,bounds));

function setStatus(message,error=false) {
  get('status').textContent = message;
  get('status').classList.toggle('error',error);
}

const draftKey = 'one-more-book-editor-v1';
const baseline = pack.levels.map(l => l.id);
const past = [], future = [];
let snapshot = JSON.stringify(pack);
let fileCopy = snapshot;
let group = null;
let storageFailed = false;
let hasDraft = false;

function draftData() {
  return {format:'book-puzzle-draft',version:1,index,pack};
}

function readDraft(data) {
  if (data?.format !== 'book-puzzle-draft' || data.version !== 1)
    throw new Error('Очікується файл чернетки версії 1. Для levels.json вибери імпорт рівнів.');
  const errors = issues(data.pack,true);
  if (errors.length) throw new Error(errors.join('\n'));
  if (!Number.isInteger(data.index) || !data.pack.levels[data.index])
    throw new Error('Некоректний номер активного рівня.');
  return data;
}

function storageStatus(message,error=false) {
  storageFailed = error;
  get('autosave').textContent = message;
  get('autosave').classList.toggle('error',error);
}

function persist() {
  try {
    localStorage.setItem(draftKey,JSON.stringify(draftData()));
    hasDraft = true;
    storageStatus('Збережено в браузері · '+new Date().toLocaleTimeString('uk-UA'));
  } catch {
    storageStatus('Сховище недоступне або заповнене. Збережи чернетку у файл.',true);
  }
}

function restore() {
  let raw;
  try {
    raw = localStorage.getItem(draftKey);
    storageStatus('Автозбереження після першої зміни');
  } catch {
    storageStatus('Сховище недоступне. Зберігай чернетку у файл.',true);
    return;
  }
  if (raw === null) return;
  try {
    const draft = readDraft(JSON.parse(raw));
    pack = draft.pack;
    index = draft.index;
    snapshot = JSON.stringify(pack);
    hasDraft = true;
    storageStatus('Відновлено з браузера');
  } catch {
    storageStatus('Не вдалося прочитати чернетку. Наступна зміна замінить її.',true);
  }
}

const fieldNames = {
  title:'Назва',hint:'Підказка',w:'Ширина',h:'Висота',color:'Колір',volume:'Том',
  seriesOrder:'Серії з перевіркою порядку',name:'Назва',bonusBook:'Книжка для бонусу',
  genre:'Жанр',series:'Серія',icon:'Символ',speaker:'Хто говорить',text:'Репліка'
};
function diagnostics() {
  const messages = issues(pack);
  const checks = get('checks');
  checks.classList.toggle('error',!!messages.length);
  checks.querySelector('summary').textContent = messages.length
    ? 'Помилок у наборі – '+messages.length+'. Переглянути'
    : 'Дані перевірено. Прохідність перевір у тестовій грі.';
  checks.querySelector('ul').replaceChildren(...messages.map(message => {
    const row = make('li');
    const match = message.match(/^Рівень (\d+)/);
    const label = message.replace(/ · (\w+) – /,(_,key) => ' · '+(fieldNames[key] ?? key)+' – ');
    if (!match) row.textContent = label;
    else row.append(button(label,() => selectLevel(Number(match[1])-1)));
    return row;
  }));
  get('order-warning').hidden = JSON.stringify(baseline) === JSON.stringify(pack.levels.map(l => l.id));
  get('undo').disabled = !past.length;
  get('redo').disabled = !future.length;
  get('previous-level').disabled = get('earlier').disabled = index===0;
  get('next-level').disabled = get('later').disabled = index===pack.levels.length-1;
  get('position').textContent = (index+1)+' / '+pack.levels.length;
  get('delete-level').disabled = pack.levels.length===1;
}

// Store the whole pack so deleting a book and cleaning references is one action.
function commit(input=null,previousIndex=index) {
  const next = JSON.stringify(pack);
  if (next === snapshot) return;
  if (!input || group !== input) {
    past.push({snapshot,index:previousIndex});
    if (past.length > 100) past.shift();
  }
  group = input;
  future.length = 0;
  snapshot = next;
  setStatus('');
  persist();
  diagnostics();
}

function travel(from,to) {
  if (!from.length) return;
  to.push({snapshot,index});
  ({snapshot,index} = from.pop());
  pack = JSON.parse(snapshot);
  selected = group = null;
  setStatus('');
  persist();
  render();
}

get('undo').onclick = () => travel(past,future);
get('redo').onclick = () => travel(future,past);
document.addEventListener('keydown',event => {
  if (document.querySelector('dialog[open]') || event.isComposing || event.altKey ||
      !(event.ctrlKey || event.metaKey) || !['KeyZ','KeyY'].includes(event.code)) return;
  event.preventDefault();
  if (event.code==='KeyY' || event.shiftKey) travel(future,past);
  else travel(past,future);
});
window.addEventListener('beforeunload',event => {
  if (storageFailed && snapshot !== fileCopy) {
    event.preventDefault();
    event.returnValue = true;
  }
});

function changeLevel(next) {
  const previous = index;
  index = next;
  selected = null;
  commit(null,previous);
  render();
}
function moveLevel(delta) {
  const next = index+delta;
  pack.levels.splice(next,0,...pack.levels.splice(index,1));
  changeLevel(next);
}
get('earlier').onclick = () => moveLevel(-1);
get('later').onclick = () => moveLevel(1);
get('previous-level').onclick = () => selectLevel(index-1);
get('next-level').onclick = () => selectLevel(index+1);
get('delete-level').onclick = () => {
  if (!confirm('Видалити рівень «'+(level().title || level().id)+'»?')) return;
  pack.levels.splice(index,1);
  changeLevel(Math.min(index,pack.levels.length-1));
};


function field(obj,key,label,type='text',minimum=0,bounds=null) {
  const node = make('label',label);
  const input = make(type==='textarea'?'textarea':'input');
  if (type!=='textarea') input.type = type;
  input.value = key === 'seriesOrder' ? (obj[key] ?? []).join(', ') : obj[key] ?? (type==='color'?'#000000':'');
  if (type === 'number') {
    input.min = minimum;
    input.step = 1;
    if (bounds) {
      const axis = key==='x' || key==='w' ? 'w' : 'h';
      const other = key==='x' || key==='y' ? axis : (axis==='w'?'x':'y');
      input.refreshLimit = () => {
        input.max = Math.max(minimum,(bounds[axis] ?? FIELD[axis])-Math.max(0,obj[other] ?? 0));
      };
      input.refreshLimit();
    }
  }
  input.addEventListener('blur',() => { group = null; });
  input.addEventListener('input',() => {
    const limited = bounds && input.value !== '' && input.valueAsNumber > Number(input.max);
    if (limited) input.value = input.max;
    if (key === 'seriesOrder')
      obj[key] = [...new Set(input.value.split(',').map(s => s.trim()).filter(Boolean))];
    else if (input.value === '') delete obj[key];
    else obj[key] = type === 'number' ? input.valueAsNumber : input.value;
    if (key==='genre' || key==='color') {
      const books = level().books;
      if (key==='genre' && obj.genre) {
        const peer = books.find(b=>b!==obj && b.genre===obj.genre);
        if (peer) obj.color = peer.color;
      }
      if (key==='color' && obj.genre) {
        for (const book of books) if (book.genre===obj.genre) book.color=obj.color;
      }
      const colors = genreColors(books);
      get('books').querySelectorAll('input[type="color"]').forEach((control,i)=>{
        control.value = colors.get(books[i].genre) ?? books[i].color ?? '#000000';
      });
    }
    if (key === 'title' && obj === level()) renderPicker();
    if (bounds) {
      for (const control of get('shelves').querySelectorAll('.geometry input')) control.refreshLimit();
    } else if ((key==='w' || key==='h') && level().books.includes(obj)) {
      if (obj[key]>FIELD[key]) input.value = obj[key] = FIELD[key];
      for (const control of get('books').querySelectorAll('.plan-fields input')) control.refreshLimit(true);
    }
    commit(input);
    if (limited) setStatus('Досягнуто межі поля або секції.',true);
    renderGrid();
  });
  node.append(input);
  return node;
}

function fields(...nodes) {
  const el = make('div');
  el.className = 'fields';
  el.append(...nodes);
  return el;
}

function renderPicker() {
  picker.replaceChildren(...pack.levels.map((item,i) => new Option((i+1)+' · '+(item.title || 'Без назви'),i,i===index,i===index)));
}

const showBooks = get('show-books');
const workspace = get('workspace');
let revision = 0, displayed = '', playable, liveState, incomplete;

// Заголовок, підказку й репліки видно тільки в тестовій грі. Не перезавантажуй
// iframe посеред введення тексту, якщо доступність оцінки не змінилася.
function workspaceKey({title,hint,dialogue,...model}) {
  return JSON.stringify(model);
}

function renderRating() {
  const complete = playable && !incomplete && playable.books.every(b => liveState[b.id].cell);
  get('evaluation').hidden = !complete;
  if (!complete) return;
  const {stars,mixed,split,unordered,bonuses} = rateArrangement(playable,liveState);
  const targets = playable.cells.flatMap(c => c.decor ?? []).filter(item => item.bonusBook);
  const score = '★'.repeat(stars)+'☆'.repeat(3-stars)+' · Бонуси '+bonuses.length+' / '+targets.length;
  const reasons = [];
  if (mixed) reasons.push('Полиць зі змішаними жанрами – '+mixed);
  if (split) reasons.push('Жанрів на різних полицях – '+split);
  if (unordered) reasons.push('Серій із порушенням порядку – '+unordered);
  const rating = get('rating');
  rating.replaceChildren(make('strong',score));
  if (reasons.length) rating.append(make('p',reasons.join('. ')+'.'));
  for (const {book,decor} of bonuses) rating.append(make('p','Бонус за сусідство «'+book+'» і «'+decor+'».'));
  if (bonuses.length<targets.length) rating.append(make('p','Для бонусу постав зазначену книжку збоку від декору.'));
}

get('solution').onclick = () => run(() => {
  const [current] = validate({levels:[level()]});
  const {moves} = restorePlan(current);
  if (moves.length!==current.books.length) throw new Error('Спершу розмісти всі книги з опорою.');
  download({[current.id]:moves},'solution.json');
});

function mode(design) {
  get('design-panel').hidden = !design;
  get('arrangement').hidden = design;
  get('design').setAttribute('aria-pressed',String(design));
  get('arrange').setAttribute('aria-pressed',String(!design));
  renderGrid();
}
get('design').onclick = () => mode(true);
get('arrange').onclick = () => { selected = null; mode(false); };

// The working copy may be unfinished. Missing prose and incomplete scoring
// metadata must not stop the author from trying a physical arrangement.
function syncWorkspace() {
  if (get('arrangement').hidden) return;
  const current = level();
  const key = workspaceKey(current);
  const invalid = issues({levels:[current]}).length>0;
  if (displayed === key && invalid===incomplete) return;
  displayed = key;
  revision++;
  const copy = structuredClone(current);
  incomplete = invalid;
  if (incomplete) {
    copy.title = copy.hint = 'Чернетка';
    delete copy.dialogue;
    delete copy.seriesOrder;
    for (const b of copy.books) {
      if (!b.title?.trim()) b.title = b.id;
      delete b.volume;
    }
    for (const c of copy.cells) for (const d of c.decor ?? [])
      if (!d.name?.trim() || !copy.books.some(b => b.id===d.bonusBook)) delete d.bonusBook;
  }
  const data = {levels:[copy]};
  const warning = get('unavailable');
  try {
    [playable] = validate(data,true);
    liveState = restorePlan(playable).state;
  } catch (error) {
    playable = null;
    renderRating();
    workspace.hidden = true;
    warning.hidden = false;
    warning.textContent = 'Виправ геометрію в режимі «Сітка шафи» або заповни дані книги. '+error.message.split('\n')[0];
    return;
  }
  workspace.hidden = false;
  warning.hidden = true;
  renderRating();
  workspace.srcdoc = gameDocument(gameTemplate,data,' data-arrange="'+revision+'"'+(incomplete?' data-incomplete':''));
}

window.addEventListener('message',event => {
  const message = event.data;
  if (event.source !== workspace.contentWindow || message?.workspace !== String(revision) ||
      !playable || get('arrangement').hidden || displayed !== workspaceKey(level())) return;
  const {action,id,place} = message;
  if (action==='undo' || action==='redo') return get(action).click();
  if (action==='select') {
    const active = level().books.findIndex(b => b.id===id);
    [...get('books').children].forEach((panel,i) => panel.dataset.active = String(i===active));
    return;
  }
  if (action==='clear') {
    for (const b of level().books) delete b.preview;
    liveState = Object.fromEntries(level().books.map(b => [b.id,{turned:false}]));
  } else if (action==='move') {
    const book = level().books.find(b => b.id===id);
    if (!book || typeof place?.turned!=='boolean') return;
    const cell = playable.cells.find(c => c.id===place.cell);
    if (place.cell!==undefined && (!cell || !Number.isInteger(place.x) || !Number.isInteger(place.y))) return;
    const candidate = {...liveState,[id]:place};
    if (boardError(playable,candidate)) return;
    liveState = candidate;
    if (cell) book.preview = {x:cell.x+place.x,y:cell.y+place.y,turned:place.turned};
    else if (place.turned) book.preview = {x:0,y:0,turned:true,inBag:true};
    else delete book.preview;
  } else return;
  // Keep the current iframe alive during a move, including its selected book and bag page.
  displayed = workspaceKey(level());
  commit();
  renderRating();
  renderBooks(level());
  if (action==='move') get('books').children[level().books.findIndex(b => b.id===id)].dataset.active = 'true';
});
get('bounds').textContent = FIELD.w+' × '+FIELD.h;
showBooks.onchange = renderGrid;

function bookRect(book) {
  if (book.preview) return {...book.preview,...dimensions(book,book.preview.turned)};
  // Spread untouched previews in rows without attempting to solve the level.
  let x=0, y=0, row=0;
  for (const item of level().books) {
    if (x+(item.w || 1)>FIELD.w) { x=0; y+=row; row=0; }
    if (y+(item.h || 1)>FIELD.h) y=0;
    if (item===book) break;
    x+=item.w || 1;
    row=Math.max(row,item.h || 1);
  }
  return {x,y,turned:false,w:book.w,h:book.h};
}

function renderGrid() {
  syncWorkspace();
  const {cells,books} = level();
  const colors = genreColors(books);
  drawerScale = Math.max(1,Math.floor(Math.min((get('grid-wrap').clientWidth-20)/FIELD.w,
    Math.max(240,window.innerHeight-350)/FIELD.h,21)));
  grid.style.width = FIELD.w*drawerScale+'px';
  grid.style.height = FIELD.h*drawerScale+'px';
  grid.style.backgroundSize = drawerScale+'px '+drawerScale+'px';
  grid.replaceChildren();
  const draw = (obj,rect,label,kind) => {
    const el = make('div',label);
    el.className = 'grid-object '+kind+(selected?.obj===obj?' active':'');
    for (const [key,n] of Object.entries({left:rect.x,top:rect.y,width:rect.w,height:rect.h}))
      el.style[key] = (n || 0)*drawerScale+'px';
    grid.append(el);
    return el;
  };
  for (const [i,cell] of cells.entries()) {
    draw(cell,cell,String(i+1),'section-box');
    for (const item of cell.decor ?? [])
      draw(item,{...item,x:cell.x+item.x,y:cell.y+item.y},item.icon || '◆','decor');
  }
  if (showBooks.checked) for (const [i,book] of books.entries()) {
    if (!book.preview || book.preview.inBag) continue;
    const rect = bookRect(book);
    const el = draw(book,rect,String(i+1),'book-plan');
    el.style.backgroundColor = colors.get(book.genre) ?? book.color;
    el.title = book.title || '';
  }
  const valid = !issues({levels:[level()]}).length;
  get('shape').textContent = valid ? 'Секцій – '+cells.length+' · окремих полиць – '+joinCells(cells).length+
    '. Спільна сторона об’єднує секції.' : 'Перевір помилки рівня перед тестом.';
  const note = get('touch-note');
  note.textContent = '';
  if (valid) {
    const {unit,trayUnit} = displaySizes(level(),layout(...FIELD.phones[0]));
    const tiny = books.flatMap((b,i) => Math.min(b.w,b.h)*Math.min(unit,trayUnit)<FIELD.small ? [i+1] : []);
    if (tiny.length) note.textContent = 'На 320 × 568 у сумці або на полиці вужчі за '+FIELD.small+' px книги № '+tiny.join(', ')+'. Перевір дотик.';
  }
}

function moveTo(target,x,y) {
  mode(true);
  const {obj,parent} = target;
  const book = level().books.includes(obj);
  const rect = book ? bookRect(obj) : obj;
  const bounds = parent ?? FIELD;
  if (!(x>=0 && y>=0 && x+(rect.w ?? 1)<=bounds.w && y+(rect.h ?? 1)<=bounds.h))
    return setStatus('Об’єкт має залишатися в межах '+(parent?'секції.':'поля.'),true);
  selected = target;
  if (book) {
    obj.preview = {x,y,turned:rect.turned};
    showBooks.checked = true;
  } else Object.assign(obj,{x,y});
  commit();
  render();
}

const directions = {ArrowLeft:[-1,0,'←'],ArrowUp:[0,-1,'↑'],ArrowDown:[0,1,'↓'],ArrowRight:[1,0,'→']};
function nudge(target,key) {
  const [dx,dy] = directions[key];
  const pos = level().books.includes(target.obj) ? bookRect(target.obj) : target.obj;
  moveTo(target,(pos.x ?? 0)+dx,(pos.y ?? 0)+dy);
}
document.addEventListener('keydown',event => {
  if (!selected || !Object.hasOwn(directions,event.key) || document.querySelector('dialog[open]') ||
      event.target.matches('input,select,textarea') || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  nudge(selected,event.key);
});

function arrows(obj,parent=null) {
  const bar = make('div');
  bar.className = 'arrows';
  for (const [key,[,,icon]] of Object.entries(directions))
    bar.append(button(icon,() => nudge({obj,parent},key)));
  return bar;
}

// Prefer a free rectangle of the requested size, then the largest smaller one.
function freeRect(items,bounds,w,h) {
  let best = null;
  for (let y=0;y<Math.min(FIELD.h,bounds.h);y++) for (let x=0;x<Math.min(FIELD.w,bounds.w);x++) {
    let width = Math.min(w,bounds.w-x);
    for (let height=1;height<=Math.min(h,bounds.h-y) && width>0;height++) {
      for (const r of items) if (r.y<y+height && r.y+r.h>y && r.x+r.w>x)
        width = Math.min(width,r.x-x);
      if (width>0 && (!best || width*height>best.w*best.h)) best={x,y,w:width,h:height};
      if (width===w && height===h) return best;
    }
  }
  return best;
}

function card(title,list,obj,parent=null,editablePosition=false) {
  const el = make('div');
  el.className = 'card';
  el.dataset.active = String(selected?.obj === obj);
  const head = make('div');
  head.className = 'card-head';
  const name = button(title,() => {
    selected = {obj,parent};
    if (!editablePosition) showBooks.checked = true;
    mode(true);
    render();
  });
  name.className = 'object-name';
  if (editablePosition) name.setAttribute('aria-pressed',el.dataset.active);
  const remove = button('Видалити',() => {
    list.splice(list.indexOf(obj),1);
    if (selected?.obj === obj || selected?.parent === obj) selected = null;
    if (list === level().books) {
      for (const cell of level().cells) {
        for (const item of cell.decor ?? []) if (item.bonusBook === obj.id) delete item.bonusBook;
      }
      if (!list.some(book => book.series === obj.series)) {
        level().seriesOrder = (level().seriesOrder ?? []).filter(series => series !== obj.series);
      }
    }
    commit(); render();
  });
  remove.setAttribute('aria-label','Видалити '+title);
  const duplicate = button('Копія',() => {
    const copy = structuredClone(obj);
    if (!editablePosition) delete copy.preview;
    if (list === level().books || list === level().cells)
      copy.id = newId(list,editablePosition ? 'shelf-' : 'book-');
    if (editablePosition) {
      const slot = freeRect(list,parent ?? FIELD,copy.w,copy.h);
      if (slot && slot.w===copy.w && slot.h===copy.h) Object.assign(copy,slot);
      else return setStatus('Для копії бракує місця. Зменш розмір або звільни місце.',true);
      selected = {obj:copy,parent};
    }
    list.push(copy);
    commit(); render();
  });
  duplicate.setAttribute('aria-label','Дублювати '+title);
  head.append(name,duplicate,remove);
  el.append(head);
  return el;
}

function bonusField(item) {
  const label = make('label','Книжка для бонусу');
  const select = make('select');
  select.className = 'bonus-select';
  select.append(new Option('Без бонусу',''));
  for (const book of level().books) select.append(new Option(book.title || book.id,book.id));
  select.value = item.bonusBook ?? '';
  select.addEventListener('change',() => {
    if (select.value) item.bonusBook = select.value;
    else delete item.bonusBook;
    commit();
    syncWorkspace();
  });
  label.append(select);
  return label;
}

function renderDialogue(current) {
  const lines = current.dialogue ?? [];
  get('lines').replaceChildren(...lines.map((line,i) => {
    const panel = make('div');
    panel.className = 'card';
    const head = make('div');
    head.className = 'card-head';
    head.append(make('strong','Репліка '+(i+1)));
    const update = dest => {
      lines.splice(i,1);
      if (dest!==undefined) lines.splice(dest,0,line);
      if (!lines.length) delete current.dialogue;
      commit();
      renderDialogue(current);
      syncWorkspace();
    };
    for (const [delta,caption,label] of [[-1,'↑','Перемістити вище'],[1,'↓','Перемістити нижче'],[0,'Видалити','Видалити']]) {
      const action = button(caption,() => update(delta ? i+delta : undefined));
      action.setAttribute('aria-label',label+' репліку '+(i+1));
      action.disabled = i+delta<0 || i+delta>=lines.length;
      head.append(action);
    }
    const text = field(line,'text','Репліка','textarea');
    text.className = 'full';
    panel.append(head,fields(field(line,'speaker','Хто говорить'),text));
    return panel;
  }));
}
get('add-line').onclick = () => {
  (level().dialogue ??= []).push({speaker:'Руська',text:''});
  commit();
  renderDialogue(level());
  syncWorkspace();
  get('lines').lastElementChild.querySelector('textarea').focus();
};

function render() {
  renderPicker();
  const current = level();
  const seriesField = field(current,'seriesOrder','Серії з перевіркою порядку (через кому)');
  seriesField.className = 'full';
  const hint = field(current,'hint','Підказка для гравця');
  hint.className = 'full';
  get('meta').replaceChildren(field(current,'title','Назва'),hint,seriesField);
  renderDialogue(current);

  const shelves = current.cells.map((cell,i) => {
    const panel = card('Полиця '+(i+1),current.cells,cell,null,true);
    const coords = fields(...boxFields(cell));
    coords.classList.add('geometry');
    panel.append(coords,arrows(cell));
    for (const [j,item] of (cell.decor ?? []).entries()) {
      const decor = card('Декор '+(j+1),cell.decor,item,cell,true);
      const location = fields(...boxFields(item,cell));
      location.classList.add('geometry');
      decor.append(location,arrows(item,cell),fields(field(item,'icon','Символ'),field(item,'name','Назва'),bonusField(item)));
      panel.append(decor);
    }
    panel.append(button('+ Декор',() => {
      const slot = freeRect(cell.decor ?? [],cell,2,2);
      if (!slot) return setStatus('У секції немає місця для декору.',true);
      const item = {...slot,icon:'🪴'};
      (cell.decor ??= []).push(item);
      selected = {obj:item,parent:cell};
      commit(); render();
    }));
    return panel;
  });
  get('shelves').replaceChildren(...shelves);
  renderBooks(current);
  diagnostics();
  renderGrid();
}

function renderBooks(current) {
  const colors = genreColors(current.books);
  const books = current.books.map((book,i) => {
    const panel = card(book.title || 'Книжка '+(i+1),current.books,book);
    const name = field(book,'title','Назва');
    name.className = 'full';
    name.querySelector('input').addEventListener('input',() => {
      const title = book.title || 'Книжка '+(i+1);
      panel.querySelector('.object-name').textContent = title;
      for (const select of document.querySelectorAll('.bonus-select')) {
        const option = [...select.options].find(item => item.value === book.id);
        if (option) option.textContent = book.title || book.id;
      }
    });
    const cover = field(book,'color','Колір','color');
    if (colors.has(book.genre)) cover.querySelector('input').value = colors.get(book.genre);
    panel.append(fields(name,field(book,'w','Ширина','number',1),field(book,'h','Висота','number',1),
      cover,field(book,'genre','Жанр'),field(book,'series','Серія'),
      field(book,'volume','Том','number',1)));
    const pos = bookRect(book);
    const controls = arrows(book);
    const coords = fields();
    coords.classList.add('plan-fields');
    for (const key of ['x','y']) {
      const label = make('label','Макет '+key.toUpperCase());
      const input = make('input');
      input.type = 'number'; input.min = 0; input.value = pos[key];
      input.refreshLimit = (adjust=false) => {
        const rect = bookRect(book);
        input.max = Math.max(0,Math.floor(key==='x'?FIELD.w-rect.w:FIELD.h-rect.h) || 0);
        input.value = adjust ? Math.min(+input.max,rect[key]) : rect[key];
        if (adjust && book.preview) book.preview[key] = +input.value;
      };
      input.refreshLimit();
      input.oninput = () => {
        if (input.value==='') return;
        const value = Math.min(+input.max,Math.max(0,Math.floor(input.valueAsNumber)));
        input.value = value;
        const {x,y,turned} = bookRect(book);
        book.preview = {x,y,turned,[key]:value};
        selected = {obj:book,parent:null}; showBooks.checked = true;
        commit(input); mode(true);
      };
      input.onblur = () => { group = null; input.value = bookRect(book)[key]; };
      label.append(input); coords.append(label);
    }
    controls.append(button(pos.turned?'Вертикально':'Горизонтально',() => {
      const turned = !pos.turned;
      const size = dimensions(book,turned);
      const rect = bookRect(book);
      book.preview = {x:Math.max(0,Math.min(rect.x,FIELD.w-(size.w || 1))),
        y:Math.max(0,Math.min(rect.y,FIELD.h-(size.h || 1))),turned};
      selected = {obj:book,parent:null}; showBooks.checked = true;
      mode(true);
      commit(); render();
    }));
    panel.append(coords,controls);
    return panel;
  });
  get('books').replaceChildren(...books);
}

grid.addEventListener('click',event => {
  if (!selected) return;
  const bounds = grid.getBoundingClientRect();
  const x = Math.floor((event.clientX-bounds.left)/drawerScale)-(selected.parent?.x ?? 0);
  const y = Math.floor((event.clientY-bounds.top)/drawerScale)-(selected.parent?.y ?? 0);
  moveTo(selected,x,y);
});
window.addEventListener('resize',renderGrid);
new ResizeObserver(renderGrid).observe(get('grid-wrap'));

function selectLevel(next) {
  index = next;
  selected = null;
  setStatus('');
  if (hasDraft) persist();
  render();
}
picker.addEventListener('change',() => selectLevel(Number(picker.value)));
get('new').addEventListener('click',() => {
  const id = newId(pack.levels,'level-');
  pack.levels.push({id,title:'Новий рівень',hint:'Розмісти всі книжки.',cells:[{id:'shelf-1',x:0,y:0,w:12,h:10}],
    books:[{id:'book-1',title:'Книжка',w:3,h:7,color:'#547964'}]});
  changeLevel(pack.levels.length-1);
});
get('duplicate').addEventListener('click',() => {
  const copy = structuredClone(level());
  copy.id = newId(pack.levels,'level-');
  copy.title = (copy.title || 'Без назви')+' (копія)';
  pack.levels.push(copy);
  changeLevel(pack.levels.length-1);
});
get('add-shelf').addEventListener('click',() => {
  const cells = level().cells;
  const slot = freeRect(cells,FIELD,12,10);
  if (!slot) return setStatus('Немає вільного місця на полі.',true);
  const item = {id:newId(cells,'shelf-'),...slot};
  cells.push(item); selected={obj:item,parent:null}; commit(); render();
});
get('add-book').addEventListener('click',() => {
  const books = level().books;
  books.push({id:newId(books,'book-'),title:'Нова книжка',w:3,h:7,color:'#465e83'});
  commit();
  render();
});

function run(action) {
  try { action(); }
  catch (error) { setStatus(error.message,true); }
}

function download(data,name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}));
  const link = make('a');
  link.href=url; link.download=name; link.click();
  setTimeout(() => URL.revokeObjectURL(url),30000);
  // Експорт гри не містить розкладки, тож не замінює резервної копії чернетки.
  if (data.format==='book-puzzle-draft' || JSON.stringify(data)===snapshot) fileCopy = snapshot;
  setStatus('Запитано завантаження '+name+'. Перевір файл у завантаженнях.');
}
get('save-draft').onclick = get('backup').onclick = () => run(() => download(draftData(),'book-puzzle.draft.json'));
get('export').onclick = () => run(() => {
  validate(pack);
  download(gameData(pack),'levels.json');
});

function confirmReplacement() {
  const dialog = get('replace');
  dialog.returnValue = 'cancel';
  return new Promise(resolve => {
    dialog.addEventListener('close',() => resolve(dialog.returnValue === 'replace'),{once:true});
    dialog.showModal();
  });
}

async function replacePack(incoming,message) {
  JSON.stringify(incoming);
  if (snapshot !== fileCopy && !await confirmReplacement()) return setStatus('Імпорт скасовано.');
  pack = incoming.pack;
  changeLevel(incoming.index);
  fileCopy = snapshot;
  persist();
  setStatus(message);
}
get('campaign').onclick = () => replacePack({pack:embedded('editor-levels'),index:0},'Вбудовану кампанію відкрито.');

function connectImport(buttonId,fileId,draft) {
  const input = get(fileId);
  get(buttonId).onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      let incoming;
      if (draft) incoming = readDraft(data);
      else {
        if (data?.format === 'book-puzzle-draft') throw new Error('Для чернетки вибери «Відкрити файл» у рядку чернетки.');
        validate(data);
        incoming = {pack:data,index:0};
      }
      await replacePack(incoming,draft ? 'Чернетку відкрито.' : 'Набір рівнів імпортовано.');
    } catch (error) { setStatus('Імпорт не виконано. '+error.message,true); }
  };
}
connectImport('import','file',false);
connectImport('load-draft','draft-file',true);


function gameData(data) {
  const copy = structuredClone(data);
  for (const l of copy.levels) for (const book of l.books) delete book.preview;
  return copy;
}

function gameDocument(template,packData,attributes='') {
  const data = JSON.stringify(packData).replaceAll('<','\\u003c');
  // Браузер блокує автофокус у sandbox. Фокус лишається у формі редактора.
  return template.replace(/(<button\b[^>]*?) autofocus(?=[\s>])/g,'$1')
    .replace('<body>','<body data-level-test'+attributes+'>')
    .replace(/(<script type="application\/json" id="level-data">)[\s\S]*?(<\/script>)/,(_,open,close)=>open+data+close);
}

const preview = get('preview');
const frame = get('test-frame');
const phone = get('phone');
const device = get('device');
for (const [i,[w,h]] of FIELD.phones.entries()) phone.add(new Option(w+' × '+h,i,false,i===1));
function resizeDevice() {
  if (!preview.open || !device.clientWidth || !device.clientHeight) return;
  const [w,h] = FIELD.phones[phone.value];
  frame.style.width = w+'px';
  frame.style.height = h+'px';
  frame.style.transform = 'scale('+Math.min(1,device.clientWidth/w,device.clientHeight/h)+')';
}
phone.onchange = resizeDevice;
new ResizeObserver(resizeDevice).observe(device);
get('test').addEventListener('click',() => run(() => {
  validate({levels:[level()]});
  preview.showModal();
  resizeDevice();
  frame.srcdoc = gameDocument(gameTemplate,gameData({levels:[level()]}));
  setStatus('');
}));
get('close-preview').addEventListener('click',() => preview.close());
preview.addEventListener('close',() => { frame.srcdoc = ''; });

restore();
render();
