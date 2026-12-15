const integer = Number.isInteger;
const positive = n => integer(n) && n > 0;
const overlap = (a,b) => a.x < b.x+b.w && b.x < a.x+a.w &&
  a.y < b.y+b.h && b.y < a.y+a.h;
const inside = (r,c) => r.x >= 0 && r.y >= 0 && r.x+r.w <= c.w && r.y+r.h <= c.h;

export function validate(data) {
  const require = (ok, message) => { if (!ok) throw new Error(message); };
  const unique = list => new Set(list.map(item => item.id)).size === list.length &&
    list.every(item => typeof item.id === 'string' && item.id.trim());
  const rect = r => integer(r.x) && r.x >= 0 && integer(r.y) && r.y >= 0 && positive(r.w) && positive(r.h);
  require(Array.isArray(data.levels) && data.levels.length && unique(data.levels), 'Некоректний список рівнів');
  for (const level of data.levels) {
    const check = (ok, message) => require(ok, level.id + ' – ' + message);
    check(level.title && level.hint, 'Назва або підказка');
    check(Array.isArray(level.cells) && level.cells.length && unique(level.cells), 'Комірки');
    check(Array.isArray(level.books) && level.books.length && unique(level.books), 'Книги');
    for (const [i, cell] of level.cells.entries()) {
      check(rect(cell) && !level.cells.slice(0,i).some(other => overlap(cell,other)), 'Геометрія комірок');
      check(cell.decor === undefined || (Array.isArray(cell.decor) && cell.decor.every((item,j) =>
        rect(item) && inside(item,cell) &&
        (item.bonusBook === undefined || (typeof item.name === 'string' && item.name.trim() &&
          level.books.some(book => book.id === item.bonusBook))) && !cell.decor.slice(0,j).some(other => overlap(item,other)))), 'Декор');
    }
    check(level.seriesOrder === undefined || (Array.isArray(level.seriesOrder) &&
      new Set(level.seriesOrder).size === level.seriesOrder.length), 'Список серій');
    for (const book of level.books) {
      check(positive(book.w) && positive(book.h) && book.title && /^#[0-9a-f]{6}$/i.test(book.color), 'Розмір, назва або колір книги');
      check(level.cells.some(cell => ((book.w <= cell.w && book.h <= cell.h) || (book.h <= cell.w && book.w <= cell.h))), 'Книга не вміщується на жодній полиці');
    }
    for (const series of level.seriesOrder ?? []) {
      const volumes = level.books.filter(book => book.series === series).map(book => book.volume);
      check(volumes.length && volumes.every(positive) && new Set(volumes).size === volumes.length, 'Номери томів');
    }
    check(level.dialogue === undefined || (Array.isArray(level.dialogue) &&
      level.dialogue.every(line => typeof line.speaker === 'string' && typeof line.text === 'string')), 'Діалог');
  }
  return data.levels;
}

export const dimensions = (book,turned) => turned ? {w:book.h,h:book.w} : {w:book.w,h:book.h};

export function boardError(level,state) {
  for (const cell of level.cells) {
    const items = level.books.flatMap(book => {
      const place = state[book.id];
      return place.cell === cell.id ? [{...place,...dimensions(book,place.turned)}] : [];
    });
    for (const [i,item] of items.entries()) {
      if (!inside(item,cell) || items.slice(0,i).some(other => overlap(item,other)) ||
        cell.decor?.some(decor => overlap(item,decor))) return 'Тут замало місця.';
      const bottom = item.y + item.h;
      if (bottom === cell.h) continue;
      for (let x = item.x; x < item.x + item.w; x++) {
        if (!items.some(other => other.y === bottom && x >= other.x && x < other.x+other.w)) {
          return 'Книгам потрібна опора по всій ширині.';
        }
      }
    }
  }
  return '';
}

export function snap(level,state,id,cell,x,y,turned,radius=3) {
  const size = dimensions(level.books.find(book => book.id === id),turned);
  let best = null;
  let distance = radius ** 2;
  for (let cy=0; cy<=cell.h-size.h; cy++) {
    for (let cx=0; cx<=cell.w-size.w; cx++) {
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
