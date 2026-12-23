// Run with Playwright and installed Chrome. All pages use an isolated profile.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const original = require('./levels.json');

async function checkWorkspace(browser) {
  const p = await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
  const errors = [];
  p.on('pageerror',err=>errors.push(err.message));
  p.on('console',m=>{if (m.type()==='error') errors.push(m.text());});
  p.setDefaultTimeout(5000);
  await p.goto(pathToFileURL(path.join(__dirname,'editor.html')).href);
  const work = p.frameLocator('#workspace');
  const bag = work.locator('#tray');
  const shelf = work.locator('[data-cell="top"]');
  const a = work.locator('[data-book="a"]');
  const waitDraft = async (id,expected) => p.waitForFunction(([id,expected])=>{
    const level = JSON.parse(localStorage.getItem('one-more-book-editor-v1'))?.pack.levels[0];
    return level && JSON.stringify(level.books.find(b=>b.id===id).preview)===JSON.stringify(expected);
  },[id,expected]);
  await a.waitFor();
  const box = await shelf.boundingBox();
  const start = await a.boundingBox();
  const at = {x:box.width/8,y:box.height*7/11};
  await p.mouse.move(start.x+start.width/2,start.y+start.height/2);
  await p.mouse.down();
  await p.mouse.move(box.x+at.x,box.y+at.y,{steps:8});
  await work.locator('.ghost').waitFor();
  await p.mouse.up();
  await waitDraft('a',{x:0,y:3,turned:false});
  await p.reload();
  await shelf.locator('[data-book="a"]').waitFor();
  await a.dragTo(bag);
  await waitDraft('a',undefined);
  await p.click('#undo');
  await shelf.locator('[data-book="a"]').waitFor();
  await p.click('#redo');
  await bag.locator('[data-book="a"]').waitFor();
  await a.tap();
  await work.locator('#rotate').tap();
  await waitDraft('a',{x:0,y:0,turned:true,inBag:true});
  await work.locator('#rotate').tap();
  await waitDraft('a',undefined);
  await shelf.tap({position:at});
  await waitDraft('a',{x:0,y:3,turned:false});
  await work.locator('#undo').click();
  await waitDraft('a',undefined);
  await p.click('#new');
  const single = work.locator('[data-book="book-1"]');
  await single.click();
  await work.locator('[data-cell="shelf-1"]').click();
  await work.getByText(/Усі книги на місці/).waitFor();
  await single.click();
  await work.locator('#undo').click();
  await bag.locator('[data-book="book-1"]').waitFor();
  await single.click();
  await work.locator('[data-cell="shelf-1"]').click();
  await work.getByText(/Усі книги на місці/).waitFor();
  const pending = p.waitForEvent('download');
  await p.click('#export');
  const exported = JSON.parse(fs.readFileSync(await (await pending).path(),'utf8'));
  assert.equal(exported.levels.at(-1).books[0].preview,undefined);
  await p.click('#test');
  await p.frameLocator('#test-frame').locator('#tray .book').waitFor();
  await p.click('#close-preview');
  await work.locator('#restart').click();
  await bag.locator('.book').waitFor();
  assert.equal(await p.evaluate(()=>localStorage.getItem('one-more-book-v1')),null);
  assert.deepEqual(errors,[]);
  await p.close();
  console.log('Interactive editor OK');
}

async function check(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  page.on('console',m=>{if (m.type()==='error') errors.push(m.text());});
  const url = pathToFileURL(path.join(__dirname,'editor.html')).href;
  const click = id => page.locator('#'+id).click();
  const title = page.locator('#meta input').first();
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('one-more-book-editor-v1')));
  const upload = (id,data) => page.setInputFiles('#'+id,{
    name:'input.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))
  });
  async function download(id) {
    const pending = page.waitForEvent('download');
    await click(id);
    return JSON.parse(fs.readFileSync(await (await pending).path(),'utf8'));
  }
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem('one-more-book-v1','{"first":true}'));
  await title.press('End');
  await title.pressSequentially('12345');
  await page.keyboard.press('Control+z');
  assert.equal(await title.inputValue(),original.levels[0].title);
  await click('redo');
  assert.equal(await title.inputValue(),original.levels[0].title+'12345');
  await title.fill('');
  const draft = await download('save-draft');
  await page.reload();
  assert.equal(await title.inputValue(),'');
  await click('export');
  assert.match(await page.textContent('#status'),/title/);
  await title.fill('Робота');
  await page.setInputFiles('#file',{name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{')});
  await page.getByText(/Імпорт не виконано/).waitFor();
  assert.equal(await title.inputValue(),'Робота');
  for (const [id,data] of [['file',draft],['file',draft.pack],['draft-file',original],
      ['draft-file',{...draft,version:2}],['draft-file',{...draft,pack:{levels:[null]}}]]) {
    await page.evaluate(() => document.getElementById('status').textContent='');
    await upload(id,data);
    await page.getByText(/Імпорт не виконано/).waitFor();
    assert.equal(await title.inputValue(),'Робота');
  }
  await upload('file',original);
  await click('replace button[value=cancel]');
  assert.equal((await state()).pack.levels[0].title,'Робота');
  await upload('draft-file',draft);
  assert.equal((await download('backup')).pack.levels[0].title,'Робота');
  await click('replace button[value=replace]');
  await page.getByText('Чернетку відкрито.').waitFor();
  assert.deepEqual(await state(),draft);
  await upload('file',original);
  await page.getByText('Набір рівнів імпортовано.').waitFor();
  assert.deepEqual(await download('export'),original);
  await click('new');
  await page.locator('#books input').nth(5).fill('Тест');
  await page.locator('#books input').nth(6).fill('1');
  await page.locator('#meta input').nth(2).fill('Тест');
  await page.getByText('+ Декор',{exact:true}).click();
  await page.locator('.bonus-select').selectOption('book-1');
  const before = await state();
  await page.locator('#books button[aria-label^="Видалити"]').click();
  const deleted = await state();
  assert.equal(deleted.pack.levels.at(-1).cells[0].decor[0].bonusBook,undefined);
  assert.deepEqual(deleted.pack.levels.at(-1).seriesOrder,[]);
  await click('undo');
  assert.deepEqual(await state(),before);
  await click('redo');
  assert.deepEqual(await state(),deleted);
  await click('undo');
  await click('duplicate');
  page.once('dialog',dialog => dialog.accept());
  await click('delete-level');
  assert.deepEqual(await state(),before);
  await click('undo');
  assert.equal((await state()).pack.levels.length,original.levels.length+2);
  await click('undo');
  assert.deepEqual(await state(),before);
  assert.equal(await page.isDisabled('#redo'),false);
  await click('add-book');
  assert.equal(await page.isDisabled('#redo'),true);
  await click('undo');
  assert.deepEqual(await state(),before);
  await click('redo');
  assert.equal((await state()).pack.levels.at(-1).books.length,2);
  await click('undo');
  await page.locator('#shelves .card .card button').first().click();
  await page.locator('#grid').click({position:{x:65,y:60}});
  assert.notDeepEqual(await state(),before);
  await click('undo');
  assert.deepEqual(await state(),before);
  await page.locator('#books button[aria-label^="Дублювати"]').first().click();
  assert.equal((await state()).pack.levels.at(-1).books.length,2);
  await click('undo');
  await click('earlier');
  assert.equal((await state()).index,original.levels.length-1);
  await click('undo');
  assert.deepEqual(await state(),before);
  await page.locator('#shelves .card .card button[aria-label^="Видалити"]').click();
  await title.fill('Книга <тест>');
  const exported = await download('export');
  await click('test');
  const game = page.frameLocator('#test-frame');
  await game.getByText('Книга <тест>').waitFor();
  await game.locator('#tray [data-book]').click();
  await game.locator('[data-cell]').click();
  await game.getByText(/Рівень пройдено/).waitFor();
  await click('close-preview');
  assert.equal(await page.evaluate(() => localStorage.getItem('one-more-book-v1')),'{"first":true}');
  await page.goto(pathToFileURL(path.join(__dirname,'play.html')).href);
  assert.equal(await page.locator('#levels option').count(),original.levels.length);
  await page.route('http://localhost/**',route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name==='levels.json') return route.fulfill({json:exported});
    if (!['index.html','style.css','decor.css','ambience.css','bindings.css','controls.css',
        'motion.mjs','app.mjs','engine.mjs','session.mjs','cabinet.mjs','bindings.mjs'].includes(name) &&
        !/^assets\/[\w-]+\.(png|webp|svg)$/.test(name)) return route.abort();
    return route.fulfill({path:path.join(__dirname,name)});
  });
  await page.goto('http://localhost/index.html');
  await click('start');
  assert.equal(await page.textContent('#title'),original.levels[0].title);
  assert.equal(await page.locator('#levels option').count(),original.levels.length+1);
  await page.addInitScript(() => Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}}));
  await page.goto(url);
  await title.fill('');
  assert.match(await page.textContent('#autosave'),/недоступне/);
  assert.equal((await download('save-draft')).pack.levels[0].title,undefined);
  assert.deepEqual(errors,[]);
  console.log('Chrome OK');
}

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try { await checkWorkspace(browser); await check(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
