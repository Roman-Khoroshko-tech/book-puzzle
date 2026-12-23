const integer = Number.isInteger;
const positive = n => integer(n) && n > 0;
export const overlap = (a,b) => a.x < b.x+b.w && b.x < a.x+a.w &&
  a.y < b.y+b.h && b.y < a.y+a.h;
const inside = (r,c) => r.x >= 0 && r.y >= 0 && r.x+r.w <= c.w && r.y+r.h <= c.h;

export const FIELD = Object.freeze({
  w:24,h:24,screenW:360,screenH:640,cabinetW:320,cabinetH:330,
  frame:8,small:24,phones:[[320,568],[360,640],[390,700],[412,800],[430,850]]
});

// Fit the 9:16 reference into the usable viewport. Keep controls finger-sized.
export function layout(width,height) {
  if (width >= 900 && height >= 600) {
    const w = Math.min(1150,width-48), h = Math.min(800,height-56);
    const bag = Math.min(360,h-274);
    return {wide:true,desktop:true,w,h,header:48,info:106,gap:18,feedback:58,bag,
      shelfW:Math.floor(w*.54),shelfH:bag+184};
  }
  if (width >= 460 && height < 540) {
    const w = Math.min(width,960);
    if (height < 300) return {wide:true,shortWide:true,w,h:height,header:36,info:52,gap:4,
      feedback:36,bag:height-64,shelfW:Math.floor(w*.44),shelfH:height-88};
    return {wide:true,w,h:height,header:40,info:62,gap:4,feedback:44,bag:height-118,
      shelfW:Math.floor(w*.44),shelfH:height-56};
  }
  if (height < 568) {
    const w = Math.min(width,Math.max(320,Math.floor(height*9/16)));
    const bag = Math.max(152,Math.round(height*.35));
    return {w,h:height,header:36,info:54,gap:4,feedback:44,bag,shelfW:Math.floor(w*.89),
      shelfH:Math.max(20,height-bag-158)};
  }
  const scale = Math.min(width/FIELD.screenW,height/FIELD.screenH,1.6);
  const w = Math.floor(FIELD.screenW*scale), h = Math.floor(FIELD.screenH*scale);
  const bag = Math.max(148,Math.round(h*.35));
  const gap = Math.round(5*scale);
  const header = h < 510 ? 0 : Math.max(36,Math.round(32*scale));
  const info = Math.max(54,Math.round(60*scale));
  const feedback = Math.max(44,Math.round(44*scale));
  const zone = h-header-info-feedback-bag-6*gap;
  return {w,h,bag,gap,header,info,feedback,
    shelfW:Math.floor(FIELD.cabinetW*scale),shelfH:Math.min(zone,Math.floor(FIELD.cabinetH*scale))};
}

export function displaySizes(l,screen) {
  const w = Math.max(1,...l.cells.map(c => c.x+c.w));
  const h = Math.max(1,...l.cells.map(c => c.y+c.h));
  const largest = Math.max(1,...l.books.map(b => Math.max(b.w,b.h)));
  const unit = Math.max(.1,Math.min((screen.shelfW-2*FIELD.frame)/w,(screen.shelfH-2*FIELD.frame)/h));
  const trayUnit = Math.max(.1,Math.min(unit,(screen.bag-(screen.shortWide?106:120))/largest));
  return {w,h,unit,trayUnit};
}

function touches(a,b) {
  return ((a.x+a.w===b.x || b.x+b.w===a.x) && a.y<b.y+b.h && b.y<a.y+a.h) ||
    ((a.y+a.h===b.y || b.y+b.h===a.y) && a.x<b.x+b.w && b.x<a.x+a.w);
}

// Only the playable copy uses composite cells. Keep source IDs and local decor intact.
export function joinCells(cells) {
  const remaining = new Set(cells);
  const result = [];
  for (const first of remaining) {
    remaining.delete(first);
    const group = [first];
    for (const part of group) for (const other of remaining) {
      if (touches(part,other)) {
        remaining.delete(other);
        group.push(other);
      }
    }
    if (group.length === 1) {
      result.push(first);
      continue;
    }
    const x = Math.min(...group.map(c => c.x)), y = Math.min(...group.map(c => c.y));
    const w = Math.max(...group.map(c => c.x+c.w))-x;
    const h = Math.max(...group.map(c => c.y+c.h))-y;
    const parts = group.map(c => ({x:c.x-x,y:c.y-y,w:c.w,h:c.h}));
    const decor = group.flatMap(c => (c.decor ?? []).map(d => ({...d,x:d.x+c.x-x,y:d.y+c.y-y})));
    const mask = Array.from({length:h},() => Array(w).fill(false));
    for (const p of parts) for (let row=p.y;row<p.y+p.h;row++) mask[row].fill(true,p.x,p.x+p.w);
    result.push({id:first.id,x,y,w,h,parts,decor,mask});
  }
  return result;
}

function fitsShape(r,c) {
  if (!inside(r,c)) return false;
  if (c.mask) for (let y=r.y;y<r.y+r.h;y++)
    for (let x=r.x;x<r.x+r.w;x++) if (!c.mask[y][x]) return false;
  return true;
}

// A free rectangle can slide left and up until it meets a wall or decor.
// Check those edges only, independently of the number of grid squares.
function hasSpace(cell,w,h) {
  if (w > cell.w || h > cell.h) return false;
  if (cell.mask) {
    for (let y=0;y<=cell.h-h;y++) for (let x=0;x<=cell.w-w;x++) {
      const rect = {x,y,w,h};
      if (fitsShape(rect,cell) && !cell.decor.some(d => overlap(rect,d))) return true;
    }
    return false;
  }
  const obstacles = cell.decor ?? [];
  const xs = [0,...obstacles.map(d => d.x+d.w)];
  const ys = [0,...obstacles.map(d => d.y+d.h)];
  return xs.some(x => x+w <= cell.w && ys.some(y => y+h <= cell.h &&
    !obstacles.some(d => overlap({x,y,w,h},d))));
}

// Drafts require a readable, editable structure, but allow incomplete fields.
export function issues(data,draft=false,arranging=false) {
  const errors = [];
  const fail = (path,message) => errors.push(path+' – '+message);
  const record = v => v && typeof v === 'object' && !Array.isArray(v);
  const named = v => typeof v === 'string' && v.trim();
  function list(items,path,ids=false,required=false) {
    if (!Array.isArray(items) || !items.every(record)) {
      fail(path,'очікується список об’єктів');
      return false;
    }
    if (!draft && required && !items.length) fail(path,'додай хоча б один об’єкт');
    if (ids) {
      const seen = new Set();
      items.forEach(({id},i) => {
        if (!named(id) || seen.has(id)) fail(path+' №'+(i+1)+' · id','потрібен унікальний ID');
        seen.add(id);
      });
    }
    return true;
  }
  function strings(obj,path,required,optional=[]) {
    for (const key of [...required,...optional]) {
      if (obj[key] !== undefined && typeof obj[key] !== 'string')
        fail(path+' · '+key,'очікується текст');
      else if (!draft && required.includes(key) && !named(obj[key]))
        fail(path+' · '+key,'заповни поле');
    }
  }
  function geometry(obj,path,position=true) {
    for (const key of position ? ['x','y','w','h'] : ['w','h']) {
      const min = key==='w' || key==='h' ? 1 : 0;
      const n = obj[key];
      if (draft ? n !== undefined && !Number.isFinite(n) : !Number.isSafeInteger(n) || n < min)
        fail(path+' · '+key,'потрібне ціле число від '+min);
    }
  }
  if (!record(data) || !Array.isArray(data.levels) || !data.levels.length)
    return ['levels – потрібен непорожній список рівнів'];
  if (data.format === 'book-puzzle-draft') return ['format – відкрий файл як чернетку'];
  if (!list(data.levels,'Рівень',true)) return errors;
  for (const [i,l] of data.levels.entries()) {
    const path = 'Рівень '+(i+1)+(named(l.id) ? ' ('+l.id+')' : '');
    const report = (field,message) => fail(path+' · '+field,message);
    strings(l,path,['title','hint']);
    if (!list(l.cells,path+' · полиці',true,true) || !list(l.books,path+' · книги',true,true)) continue;
    const series = l.seriesOrder === undefined ? [] : l.seriesOrder;
    if (!Array.isArray(series) || !series.every(named) || new Set(series).size !== series.length) {
      report('seriesOrder','потрібен список унікальних назв серій');
      continue;
    }
    const start = errors.length;
    let free = 0;
    for (const [j,c] of l.cells.entries()) {
      const shelf = path+' · полиця '+(j+1);
      geometry(c,shelf);
      if (!draft && !inside(c,FIELD)) fail(shelf+' · x, y, w, h','за межами поля '+FIELD.w+' × '+FIELD.h);
      if ('mask' in c || 'parts' in c) fail(shelf,'службові поля mask і parts неприпустимі');
      if (!draft && l.cells.slice(0,j).some(other => overlap(c,other)))
        fail(shelf+' · x, y, w, h','перетин з іншою полицею');
      if (positive(c.w) && positive(c.h)) free += c.w*c.h;
      if (c.decor === undefined || !list(c.decor,shelf+' · decor')) continue;
      for (const [k,d] of c.decor.entries()) {
        const item = shelf+' · декор '+(k+1);
        geometry(d,item);
        strings(d,item,[],['icon','name','bonusBook']);
        if (draft) continue;
        if (!inside(d,c)) fail(item+' · x, y, w, h','за межами полиці');
        if (c.decor.slice(0,k).some(other => overlap(d,other)))
          fail(item+' · x, y, w, h','перетин з іншим декором');
        if (d.bonusBook !== undefined) {
          if (!named(d.name)) fail(item+' · name','вкажи назву для бонусу');
          if (!l.books.some(b => b.id === d.bonusBook)) fail(item+' · bonusBook','книжку не знайдено');
        }
        if (positive(d.w) && positive(d.h)) free -= d.w*d.h;
      }
    }
    const checkSpace = !draft && !arranging && start === errors.length;
    const playable = checkSpace ? joinCells(l.cells) : [];
    let area = 0;
    const volumes = new Map(series.map(name => [name,new Set()]));
    for (const [j,b] of l.books.entries()) {
      const book = path+' · книжка '+(j+1)+(named(b.id) ? ' ('+b.id+')' : '');
      geometry(b,book,false);
      if (b.preview !== undefined && (!record(b.preview) || !integer(b.preview.x) ||
          !integer(b.preview.y) || typeof b.preview.turned !== 'boolean' ||
          (b.preview.inBag !== undefined && typeof b.preview.inBag !== 'boolean')))
        fail(book+' · preview','некоректна позиція макета');
      strings(b,book,['title'],['genre','series']);
      if (!(draft && b.color === undefined) && (typeof b.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(b.color)))
        fail(book+' · color','очікується колір #RRGGBB');
      const seen = volumes.get(b.series);
      if (draft ? b.volume !== undefined && !Number.isFinite(b.volume)
                : (seen || b.volume !== undefined) && (!positive(b.volume) || seen?.has(b.volume)))
        fail(book+' · volume','потрібен додатний цілий номер без повторів у контрольованій серії');
      seen?.add(b.volume);
      if (positive(b.w) && positive(b.h)) area += b.w*b.h;
      if (checkSpace && positive(b.w) && positive(b.h) &&
          !playable.some(c => hasSpace(c,b.w,b.h) || hasSpace(c,b.h,b.w)))
        fail(book+' · w, h','немає вільного прямокутника в жодній орієнтації з урахуванням декору');
    }
    if (checkSpace && area > free) report('полиці · w, h','бракує площі після декору. Вільно '+free+', потрібно '+area);
    if (!draft) for (const [name,seen] of volumes)
      if (!seen.size) report('seriesOrder','немає книжок серії «'+name+'»');
  }
  return errors;
}

// Для старих наборів з різними обкладинками беремо перший колір жанру.
export function genreColors(books) {
  const colors = new Map();
  for (const {genre,color} of books) {
    if (genre && color && !colors.has(genre)) colors.set(genre,color);
  }
  return colors;
}

export function validate(data,arranging=false) {
  const errors = issues(data,false,arranging);
  if (errors.length) throw new Error(errors.join('\n'));
  return data.levels.map(l => {
    const colors = genreColors(l.books);
    const books = l.books.map(b => ({...b,color:colors.get(b.genre) ?? b.color}));
    return {...l,books,cells:joinCells(l.cells)};
  });
}


export const dimensions = (book,turned) => turned ? {w:book.h,h:book.w} : {w:book.w,h:book.h};

// Author coordinates are global. Restore supports first, even when the book list
// is in another order. Invalid free-form sketches stay intact in the draft.
export function restorePlan(level) {
  const state = Object.fromEntries(level.books.map(b => [b.id,{turned:b.preview?.turned ?? false}]));
  const placed = level.books.filter(b => b.preview && !b.preview.inBag);
  const bottom = b => b.preview.y + dimensions(b,b.preview.turned).h;
  const skipped = [], moves = [];
  for (const b of placed.sort((a,b) => bottom(b)-bottom(a))) {
    const {x,y,turned} = b.preview;
    const size = dimensions(b,turned);
    const cell = level.cells.find(c => fitsShape({x:x-c.x,y:y-c.y,...size},c));
    if (cell) {
      const place = snap(level,state,b.id,cell,x-cell.x,y-cell.y,turned,0);
      if (place) {
        state[b.id] = place;
        moves.push({id:b.id,...place});
        continue;
      }
    }
    skipped.push(b.id);
  }
  return {state,skipped,moves};
}

export function boardError(level,state) {
  for (const {id} of level.books) {
    const p = state?.[id];
    if (typeof p?.turned !== 'boolean') return 'Некоректний стан книги «'+id+'».';
    if (p.cell !== undefined && (!integer(p.x) || !integer(p.y) ||
        !level.cells.some(c => c.id === p.cell))) return 'Перевір полицю та координати книги «'+id+'».';
  }
  for (const cell of level.cells) {
    const items = level.books.flatMap(book => {
      const place = state[book.id];
      return place.cell === cell.id ? [{...place,...dimensions(book,place.turned)}] : [];
    });
    for (const [i,item] of items.entries()) {
      if (!fitsShape(item,cell) || items.slice(0,i).some(other => overlap(item,other)) ||
        cell.decor?.some(decor => overlap(item,decor))) return 'Тут замало місця.';
      const bottom = item.y + item.h;
      if (bottom === cell.h) continue;
      let supported = 0;
      for (let x = item.x; x < item.x + item.w; x++) {
        const ledge = cell.mask && !cell.mask[bottom][x];
        if (ledge || items.some(other => other.y === bottom && x >= other.x && x < other.x+other.w))
          supported++;
      }
      if (2*supported < item.w) return 'Книзі потрібна опора щонайменше під половиною ширини.';
    }
  }
  return '';
}

export function snap(level,state,id,cell,x,y,turned,radius=3) {
  const book = level.books.find(book => book.id === id);
  if (!book || !cell || !level.cells.includes(cell) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const size = dimensions(book,turned);
  let best = null;
  let distance = radius ** 2;
  const maxY = Math.min(cell.h-size.h,Math.floor(y+radius));
  const maxX = Math.min(cell.w-size.w,Math.floor(x+radius));
  for (let cy=Math.max(0,Math.ceil(y-radius)); cy<=maxY; cy++) {
    for (let cx=Math.max(0,Math.ceil(x-radius)); cx<=maxX; cx++) {
      const delta = (cx-x)**2+(cy-y)**2;
      if (delta > distance || (best && delta === distance)) continue;
      const place = {cell:cell.id,x:cx,y:cy,turned};
      if (!boardError(level,{...state,[id]:place})) {
        best = place;
        distance = delta;
      }
    }
  }
  return best;
}

export function rateArrangement(level,state) {
  let mixed = 0;
  let split = 0;
  let unordered = 0;
  const bonuses = [];
  const genres = new Map();
  for (const cell of level.cells) {
    const books = level.books.filter(book => state[book.id].cell === cell.id);
    const counts = new Map();
    for (const book of books) {
      if (!book.genre) continue;
      counts.set(book.genre,(counts.get(book.genre) ?? 0)+1);
    }
    if (counts.size > 1) mixed++;
    for (const genre of counts.keys()) {
      genres.set(genre,(genres.get(genre) ?? 0)+1);
    }
    for (const item of cell.decor ?? []) {
      const book = books.find(book => book.id === item.bonusBook);
      if (!book) continue;
      const placed = state[book.id];
      const {w,h} = dimensions(book,placed.turned);
      const beside = placed.x+w === item.x || item.x+item.w === placed.x;
      if (beside && placed.y < item.y+item.h && item.y < placed.y+h) {
        bonuses.push({book:book.title,decor:item.name});
      }
    }
  }
  for (const shelves of genres.values()) if (shelves > 1) split++;
  for (const series of level.seriesOrder ?? []) {
    const books = level.books.filter(book => book.series === series).sort((a,b) => a.volume-b.volume);
    const first = state[books[0].id];
    const bottom = first.y + dimensions(books[0],first.turned).h;
    if (books.some((book,i) => {
      const place = state[book.id];
      return place.cell !== first.cell || place.turned || place.y + book.h !== bottom ||
        (i > 0 && place.x < state[books[i-1].id].x + books[i-1].w);
    })) unordered++;
  }
  return {stars:Math.max(1,3-mixed-split-unordered),mixed,split,unordered,bonuses};
}
