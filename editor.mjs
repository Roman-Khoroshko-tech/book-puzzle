import {validate} from './engine.mjs';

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
const boxFields = obj => coordinateFields.map(([key,label]) => field(obj,key,label,'number',key === 'w' || key === 'h' ? 1 : 0));

function setStatus(message,error=false) {
  get('status').textContent = message;
  get('status').classList.toggle('error',error);
}

function field(obj,key,label,type='text',minimum=0) {
  const node = make('label',label);
  const input = make('input');
  input.type = type;
  input.value = obj[key] ?? '';
  if (type === 'number') {
    input.min = minimum;
    input.step = 1;
  }
  input.addEventListener('input',() => {
    if (input.value === '') delete obj[key];
    else obj[key] = type === 'number' ? input.valueAsNumber : input.value;
    if (key === 'title' && obj === level()) renderPicker();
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

function renderGrid() {
  const cells = level().cells;
  const extents = key => Math.max(0,...cells.map(c => Math.min(200,(c[key] || 0)+(c[key==='x'?'w':'h'] || 0))));
  const width = Math.max(16,extents('x')+2);
  const height = Math.max(10,extents('y')+2);
  drawerScale = Math.max(8,Math.min(19,Math.floor((get('grid-wrap').clientWidth-20)/width)));
  grid.style.width = width*drawerScale+'px';
  grid.style.height = height*drawerScale+'px';
  grid.style.backgroundSize = drawerScale+'px '+drawerScale+'px';
  grid.replaceChildren();
  const draw = (obj,x,y,label,decor=false) => {
    const el = make('div',label);
    el.className = 'grid-object'+(decor?' decor':'')+(selected?.obj===obj?' active':'');
    for (const [key,n] of Object.entries({left:x,top:y,width:obj.w,height:obj.h})) {
      el.style[key] = (n || 0)*drawerScale+'px';
    }
    grid.append(el);
  };
  for (const [i,cell] of cells.entries()) {
    draw(cell,cell.x,cell.y,'Полиця '+(i+1));
    for (const item of cell.decor ?? []) {
      draw(item,cell.x+item.x,cell.y+item.y,item.icon || '◆',true);
    }
  }
}

function card(title,list,obj,parent=null,editablePosition=false) {
  const el = make('div');
  el.className = 'card';
  el.dataset.active = String(selected?.obj === obj);
  const head = make('div');
  head.className = 'card-head';
  const name = editablePosition ? button(title,() => { selected={obj,parent}; render(); }) : make('strong',title);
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
    render();
  });
  remove.setAttribute('aria-label','Видалити '+title);
  head.append(name,remove);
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
  });
  label.append(select);
  return label;
}

function render() {
  renderPicker();
  const current = level();
  const seriesField = field({series:(current.seriesOrder ?? []).join(', ')},'series','Серії з перевіркою порядку (через кому)');
  seriesField.className = 'full';
  seriesField.querySelector('input').addEventListener('input',event => {
    current.seriesOrder = [...new Set(event.target.value.split(',').map(s => s.trim()).filter(Boolean))];
  });
  const hint = field(current,'hint','Підказка для гравця');
  hint.className = 'full';
  get('meta').replaceChildren(field(current,'title','Назва'),hint,seriesField);

  const shelves = current.cells.map((cell,i) => {
    const panel = card('Полиця '+(i+1),current.cells,cell,null,true);
    const coords = fields(...boxFields(cell));
    coords.classList.add('geometry');
    panel.append(coords);
    for (const [j,item] of (cell.decor ?? []).entries()) {
      const decor = card('Декор '+(j+1),cell.decor,item,cell,true);
      const location = fields(...boxFields(item));
      location.classList.add('geometry');
      decor.append(location,fields(field(item,'icon','Символ'),field(item,'name','Назва'),bonusField(item)));
      panel.append(decor);
    }
    panel.append(button('+ Декор',() => {
      const h = Math.min(2,cell.h || 1);
      const item = {x:0,y:Math.max(0,(cell.h || 1)-h),w:Math.min(2,cell.w || 1),h,icon:'🪴'};
      (cell.decor ??= []).push(item);
      selected = {obj:item,parent:cell};
      render();
    }));
    return panel;
  });
  get('shelves').replaceChildren(...shelves);

  const books = current.books.map((book,i) => {
    const panel = card(book.title || 'Книжка '+(i+1),current.books,book);
    const name = field(book,'title','Назва');
    name.className = 'full';
    name.querySelector('input').addEventListener('input',() => {
      const title = book.title || 'Книжка '+(i+1);
      panel.querySelector('strong').textContent = title;
      for (const select of document.querySelectorAll('.bonus-select')) {
        const option = [...select.options].find(item => item.value === book.id);
        if (option) option.textContent = book.title || book.id;
      }
    });
    panel.append(fields(name,field(book,'w','Ширина','number',1),field(book,'h','Висота','number',1),
      field(book,'color','Колір','color'),field(book,'genre','Жанр'),field(book,'series','Серія'),
      field(book,'volume','Том','number',1)));
    return panel;
  });
  get('books').replaceChildren(...books);
  renderGrid();
}

grid.addEventListener('click',event => {
  if (!selected) return;
  const bounds = grid.getBoundingClientRect();
  const x = Math.floor((event.clientX-bounds.left)/drawerScale)-(selected.parent?.x ?? 0);
  const y = Math.floor((event.clientY-bounds.top)/drawerScale)-(selected.parent?.y ?? 0);
  if (x < 0 || y < 0) return setStatus('Вибери клітинку в межах полиці.',true);
  Object.assign(selected.obj,{x,y});
  render();
});
new ResizeObserver(renderGrid).observe(get('grid-wrap'));

picker.addEventListener('change',() => { index=Number(picker.value); selected=null; setStatus(''); render(); });
get('new').addEventListener('click',() => {
  const id = newId(pack.levels,'level-');
  pack.levels.push({id,title:'Новий рівень',hint:'Розмісти всі книжки.',cells:[{id:'shelf-1',x:0,y:0,w:12,h:10}],
    books:[{id:'book-1',title:'Книжка',w:3,h:7,color:'#547964'}]});
  index=pack.levels.length-1; selected=null; setStatus('Новий рівень додано.'); render();
});
get('duplicate').addEventListener('click',() => {
  const copy = structuredClone(level());
  copy.id = newId(pack.levels,'level-');
  copy.title += ' (копія)';
  pack.levels.push(copy);
  index=pack.levels.length-1; selected=null; setStatus('Копію рівня додано.'); render();
});
get('add-shelf').addEventListener('click',() => {
  const cells = level().cells;
  const item = {id:newId(cells,'shelf-'),x:0,y:Math.max(0,...cells.map(cell=>cell.y+cell.h+1 || 0)),w:12,h:10};
  cells.push(item); selected={obj:item,parent:null}; render();
});
get('add-book').addEventListener('click',() => {
  const books = level().books;
  books.push({id:newId(books,'book-'),title:'Нова книжка',w:3,h:7,color:'#465e83'});
  render();
});

function run(action) {
  try { action(); }
  catch (error) { setStatus(error.message,true); }
}

get('import').addEventListener('click',() => get('file').click());
get('file').addEventListener('change',async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const incoming = JSON.parse(await file.text());
    validate(incoming);
    pack = incoming;
    index=0; selected=null; setStatus('Рівні імпортовано. Експорт збереже поточний набір.'); render();
  } catch (error) { setStatus('Імпорт не виконано. '+error.message,true); }
});

get('export').addEventListener('click',() => run(() => {
  validate(pack);
  const url = URL.createObjectURL(new Blob([JSON.stringify(pack,null,2)+'\n'],{type:'application/json'}));
  const link = make('a');
  link.href=url; link.download='levels.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
  setStatus('Файл levels.json підготовлено.');
}));

function testDocument(template,current) {
  const data = JSON.stringify({levels:[current]}).replaceAll('<','\\u003c');
  return template.replace('<body>','<body data-level-test>')
    .replace(/(<script type="application\/json" id="level-data">)[\s\S]*?(<\/script>)/,(_,open,close)=>open+data+close);
}

const preview = get('preview');
const frame = get('test-frame');
get('test').addEventListener('click',() => run(() => {
  validate({levels:[level()]});
  frame.srcdoc = testDocument(gameTemplate,level());
  preview.showModal();
  setStatus('');
}));
get('close-preview').addEventListener('click',() => preview.close());
preview.addEventListener('close',() => { frame.srcdoc = ''; });

render();
