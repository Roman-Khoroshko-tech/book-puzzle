const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const campaign = require('./levels.json');
const solutions = require('./docs/solutions.json');

// Дві секції, книжка на стику й два незалежні штрафи.
const sample = {
  id:'shelf',title:'Весна',hint:'Постав обидві книги.',seriesOrder:['Ліс'],
  cells:[
    {id:'left',x:4,y:6,w:3,h:4},
    {id:'right',x:7,y:6,w:3,h:4,decor:[{x:1,y:2,w:2,h:2,name:'Лис',bonusBook:'b'}]}
  ],
  books:[
    {id:'a',title:'Дуб',color:'#227755',genre:'Казка',series:'Ліс',volume:2,w:2,h:4,preview:{x:4,y:6,turned:false}},
    {id:'b',title:'Сосна',color:'#223344',genre:'Роман',series:'Ліс',volume:1,w:2,h:4,preview:{x:6,y:6,turned:false}}
  ]
};

async function check(browser) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  page.on('console',message => { if (message.type()==='error') errors.push(message.text()); });
  page.setDefaultTimeout(7000);
  const click = id => page.click('#'+id);
  const download = async id => {
    const pending = page.waitForEvent('download');
    await click(id);
    return JSON.parse(fs.readFileSync(await (await pending).path(),'utf8'));
  };
  const upload = levels => page.setInputFiles('#draft-file',{
    name:'layout.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'book-puzzle-draft',version:1,index:0,pack:{levels}}))
  });
  await page.goto(pathToFileURL(path.join(__dirname,'editor.html')).href);
  const old = structuredClone(campaign.levels[4]);
  const key = old.books.find(b=>b.id==='key');
  assert.equal(key.title,'Злий клоун');
  key.title='Воно';
  old.title='Колекція під наглядом Пеннівайза';
  old.cells[1].decor[0].name='Пеннівайз';
  old.books[0].title='Моя назва';
  await page.evaluate(level=>localStorage.setItem('one-more-book-editor-v1',JSON.stringify({
    format:'book-puzzle-draft',version:1,index:0,pack:{levels:[level]}
  })),old);
  await page.reload();
  await page.frameLocator('#workspace').getByText('Злий клоун',{exact:true}).waitFor({state:'attached'});
  const restored = (await download('export')).levels[0];
  assert.equal(restored.books[0].title,'Моя назва');
  assert.equal(restored.books.find(b=>b.id==='key').title,'Злий клоун');
  assert.equal(restored.cells[1].decor[0].name,'Фігурка клоуна');
  assert.equal(restored.title,'Колекція під наглядом клоуна');
  await page.evaluate(()=>localStorage.removeItem('one-more-book-editor-v1'));
  await page.reload();
  await click('next-level');
  assert.equal(await page.inputValue('#levels'),'1');
  await click('previous-level');
  assert.equal(await page.inputValue('#levels'),'0');
  assert.equal(await page.isDisabled('#undo'),true);
  await upload([sample]);
  await page.waitForSelector('#evaluation');
  assert.match(await page.textContent('#rating'),/★☆☆.*1 \/ 1.*змішаними жанрами.*порушенням порядку.*Сосна.*Лис/);
  const solution = await download('solution');
  assert.deepEqual(solution.shelf,[
    {id:'a',cell:'left',x:0,y:0,turned:false},
    {id:'b',cell:'left',x:2,y:0,turned:false}
  ]);
  const text = 'Тут <ліс> і </script>!';
  await page.locator('#meta input').nth(1).fill(text);
  await page.reload();
  assert.equal(await page.locator('#meta input').nth(1).inputValue(),text);
  const exported = await download('export');
  assert.equal(exported.levels[0].books[0].preview,undefined);
  assert.equal(exported.levels[0].hint,text);
  await click('campaign');
  await page.click('#replace button[value=cancel]');
  assert.equal(await page.locator('#levels option').count(),1);
  await click('campaign');
  await page.click('#replace button[value=replace]');
  await page.waitForSelector('#levels option[value="1"]',{state:'attached'});
  assert.deepEqual(await download('export'),campaign);
  await click('undo');
  await page.waitForSelector('#evaluation');
  await click('redo');
  const workspace = page.frameLocator('#workspace');
  await workspace.locator('[data-book="e"]').waitFor();
  const checkPlant = async el => {
    const style = getComputedStyle(el,'::after');
    const image = new Image();
    image.src = style.backgroundImage.match(/^url\("([^"]+)"\)/)[1];
    await image.decode();
    const rect = el.getBoundingClientRect();
    return [style.backgroundSize.split(',')[0],Math.abs(rect.width/5-rect.height/7)<.02];
  };
  assert.deepEqual(await workspace.locator('.decor').evaluate(checkPlant),['contain',true]);
  await click('design');
  assert.deepEqual(await page.locator('#grid .decor').evaluate(checkPlant),['contain',true]);
  await click('arrange');
  for (const width of [320,360,768,1366]) {
    await page.setViewportSize({width,height:720});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth),true,'Ширина '+width);
    const visible = await workspace.locator('#game').evaluate(async el => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rect = selector => el.querySelector(selector).getBoundingClientRect();
      const shelf = rect('#cabinet'), tray = rect('#tray'), buttons = rect('.actions');
      return shelf.top>=0 && shelf.bottom<tray.top && tray.height>=60 && buttons.bottom<=innerHeight+1 &&
        [...el.querySelectorAll('#tray .book')].every(book => {
          const r = book.getBoundingClientRect();
          return r.top>=tray.top-1 && r.bottom<=tray.bottom+1 && r.left>=0 && r.right<=innerWidth+1;
        });
    });
    assert.equal(visible,true,'Шафа та сумка за ширини '+width);
  }
  const {validate} = await import('./engine.mjs');
  const draft = structuredClone(campaign);
  const boards = validate(draft);
  for (const [i,level] of draft.levels.entries()) {
    for (const move of solutions[level.id]) {
      const cell = boards[i].cells.find(c => c.id===move.cell);
      level.books.find(book => book.id===move.id).preview = {
        x:cell.x+move.x,y:cell.y+move.y,turned:move.turned
      };
    }
  }
  await upload(draft.levels);
  await page.waitForSelector('#evaluation');
  for (const [i,level] of draft.levels.entries()) {
    await page.selectOption('#levels',String(i));
    const bonuses = level.cells.flatMap(c => c.decor ?? []).filter(item => item.bonusBook).length;
    assert.equal(await page.isVisible('#evaluation'),true,level.id);
    assert.equal(await page.textContent('#rating strong'),'★★★ · Бонуси '+bonuses+' / '+bonuses,level.id);
  }
  await page.reload();
  assert.equal(await page.inputValue('#levels'),String(draft.levels.length-1));
  await page.frameLocator('#workspace').locator('.shelved').first().waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('one-more-book-v1')),null);
  assert.deepEqual(errors,[]);
  console.log('Редактор · оцінка, контрольні ходи, підказку, кампанія та чернетка перевірені');
}

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try { await check(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
