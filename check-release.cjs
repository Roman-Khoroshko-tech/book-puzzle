const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readFileSync,readdirSync} = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const campaign = require('./levels.json');
const solutions = require('./docs/solutions.json');
const files = ['index.html','engine.mjs','session.mjs','app.mjs','levels.json','style.css','decor.css','motion.mjs',
  'cabinet.mjs','bindings.mjs','ambience.css','bindings.css','controls.css',
  ...readdirSync(path.join(__dirname,'assets')).map(name=>'assets/'+name)];
const pagesFiles = ['index.html','manifest.webmanifest','sw.js','assets/icon-180.png','assets/icon-192.png','assets/icon-512.png'];
const types = {webmanifest:'application/manifest+json',js:'text/javascript',html:'text/html',mjs:'text/javascript',css:'text/css',json:'application/json',
  svg:'image/svg+xml',png:'image/png',webp:'image/webp'};
const site = createServer((req,res) => {
  const route = req.url.split('?')[0];
  const published = pagesFiles.find(f=>'/book-puzzle/'+f===route);
  const name = route==='/book-puzzle/' ? '_site/index.html' : published ? '_site/'+published :
    files.find(f => '/source/'+f === req.url);
  if (!name) return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':types[name.split('.').at(-1)]});
  res.end(readFileSync(path.join(__dirname,name)));
});
const errors = [];
async function pageFor(browser,options={}) {
  const page = await browser.newPage({viewport:{width:360,height:640},hasTouch:true,isMobile:true,
    reducedMotion:'reduce',...options});
  page.setDefaultTimeout(4000);
  page.on('console',m => { if (m.type()==='error') errors.push(m.text()); });
  page.on('pageerror',e => errors.push(e.message));
  page.on('response',r => { if (r.status()>=400) errors.push(r.url()); });
  page.on('requestfailed',r => errors.push(r.url()));
  return page;
}
async function center(page,selector) {
  const r = await page.locator(selector).boundingBox();
  assert.ok(r,selector);
  return {x:r.x+r.width/2,y:r.y+r.height/2};
}
async function tap(page,selector) {
  const p = await center(page,selector);
  await page.touchscreen.tap(p.x,p.y);
}

async function checkInstall(context,root) {
  const page = context.pages()[0];
  page.setDefaultTimeout(6000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(root);
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.scriptURL),root+'sw.js');
  const cdp = await page.context().newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors,[]);
  const data = JSON.parse(manifest.data);
  for (const name of [data.name,data.short_name,await page.title(),await page.textContent('#logo'),
    ...await page.locator('meta[name="apple-mobile-web-app-title"],meta[name="application-name"]').evaluateAll(
      nodes=>nodes.map(node=>node.content))]) assert.equal(name,'Ще одну книжку!');
  assert.equal(data.display,'standalone');
  for (const key of ['id','start_url','scope']) assert.equal(new URL(data[key],root).href,root);
  assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors,[]);
  assert.equal(await page.locator('#install, #install-guide').count(),0);
  assert.ok(await page.evaluate(()=>window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true}))),
    'Гра залишає встановлення браузеру');
  await page.context().setOffline(true);
  const response = await page.reload();
  assert.ok(response.fromServiceWorker());
  await page.tap('#start');
  assert.equal(await page.locator('#levels option').count(),50);
  await page.tap('#tray [data-book="a"]');
  const shelf = await page.locator('[data-cell="top"]').boundingBox();
  await page.touchscreen.tap(shelf.x+shelf.width/8,shelf.y+shelf.height*7/11);
  await page.waitForSelector('.shelved');
  assert.ok((await page.goto(root+'index.html?offline=1')).fromServiceWorker());
  await page.tap('#start');
  await page.waitForSelector('.shelved');
  for (const size of [180,192,512]) {
    const dimensions = await page.evaluate(async n=>{
      const icon = new Image();
      icon.src = './assets/icon-'+n+'.png';
      await icon.decode();
      return [icon.naturalWidth,icon.naturalHeight];
    },size);
    assert.deepEqual(dimensions,[size,size]);
  }
  await page.close();
  console.log('Маніфест, встановлюваність, іконки та відновлення ходу без мережі перевірено');
}

async function gesture(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type,...touchPoints) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const a = {...await center(page,'#tray [data-book="a"]'),id:1};
  const shelf = await page.locator('[data-cell="top"]').boundingBox();
  const to = {x:shelf.x+shelf.width/8,y:shelf.y+shelf.height*7/11,id:1};
  await page.emulateMedia({reducedMotion:'no-preference'});
  const middle = {x:shelf.x+shelf.width/2,y:shelf.y+shelf.height*.75,id:1};
  await send('touchStart',a);
  await send('touchMove',middle);
  await page.waitForSelector('.ghost');
  await send('touchStart',middle,{x:middle.x+50,y:middle.y,id:2});
  await send('touchMove',middle,{x:middle.x,y:middle.y+50,id:2});
  await page.waitForSelector('.carried.turned');
  assert.deepEqual(await page.locator('.carried,.ghost').evaluateAll(nodes =>
    nodes.map(el=>el.getAnimations().find(a=>a.id==='book-turn')?.effect.getTiming().duration)),[250,250]);
  await send('touchCancel');
  await tap(page,'#tray [data-book="a"]');
  const turns = await page.evaluate(() => {
    const rotate = document.querySelector('#rotate');
    const selected = () => document.querySelector('#tray [aria-pressed=true]');
    rotate.click();
    const animation = selected().getAnimations().find(a=>a.id==='book-turn');
    animation.pause();
    animation.currentTime = 125;
    const matrix = new DOMMatrixReadOnly(getComputedStyle(selected()).transform);
    for (let i=0;i<9;i++) rotate.click();
    return [Math.round(Math.atan2(matrix.b,matrix.a)*180/Math.PI),selected().classList.contains('turned')];
  });
  assert.deepEqual(turns,[-45,false]);
  await page.click('#restart');
  await page.emulateMedia({reducedMotion:'reduce'});
  await send('touchStart',a);
  await send('touchMove',to);
  await page.waitForSelector('.ghost');
  await send('touchCancel');
  assert.equal(await page.locator('.carried,.ghost,.shelved,.in-hand').count(),0);
  await send('touchStart',a);
  await send('touchStart',a,{x:a.x+50,y:a.y,id:2});
  await send('touchMove',a,{x:a.x,y:a.y-50,id:2});
  await page.waitForSelector('.carried.turned');
  assert.equal(await page.locator('.carried').evaluate(el=>el.getAnimations().some(a=>a.id==='book-turn')),false);
  await send('touchEnd');
  await page.waitForSelector('#tray .turned');
  await page.click('#undo');
  assert.equal(await page.locator('#tray .turned').count(),0);
  await send('touchStart',a);
  await send('touchMove',to);
  await page.waitForSelector('.ghost');
  await page.setViewportSize({width:640,height:360});
  await page.waitForSelector('#game.wide');
  await send('touchEnd');
  assert.equal(await page.locator('.carried,.ghost,.shelved,.in-hand').count(),0);
  await page.setViewportSize({width:360,height:640});
  await page.waitForSelector('#game:not(.wide)');
  await send('touchStart',a);
  await send('touchMove',to);
  await send('touchEnd');
  await page.waitForSelector('.shelved');
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await page.evaluate(()=>{
    document.querySelector('#rotate').click();
    return document.querySelector('.shelved.turned').getAnimations().find(a=>a.id==='book-turn')?.effect.getTiming().duration;
  }),250);
  await page.click('#undo');
  await page.waitForSelector('.shelved:not(.turned)');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();
  await page.tap('#start');
  assert.equal(await page.locator('.shelved').count(),1);
  await tap(page,'#undo');
  assert.equal(await page.locator('.shelved').count(),0);
  await cdp.detach();
  console.log('Переривання, поворот двома пальцями, перетягування і відновлення перевірено');
}

async function play(page,levels) {
  let steps=0;
  for (const [i,l] of levels.entries()) {
    assert.equal(await page.inputValue('#levels'),String(i));
    assert.equal(await page.textContent('#title'),l.title);
    for (const [j,move] of solutions[l.id].entries()) {
      const {id,turned,x,y} = move;
      const cell = l.cells.find(c => c.id===move.cell);
      const b = l.books.find(book => book.id===id);
      const selector = '#tray [data-book="'+id+'"]';
      if (!await page.locator(selector).count()) {
        while (await page.isEnabled('#prev-page')) await tap(page,'#prev-page');
        while (!await page.locator(selector).count()) {
          assert.ok(await page.isEnabled('#next-page'),l.id+' '+id);
          await tap(page,'#next-page');
        }
      }
      await tap(page,selector);
      assert.equal(await page.getAttribute(selector,'aria-pressed'),'true',l.id+' · вибір '+id);
      if (l.id==='collection' && id==='key') {
        assert.equal(await page.locator(selector+' .binding b').textContent(),'Злий клоун');
        assert.equal(await page.locator(selector+' .binding strong').textContent(),b.genre);
        assert.match(await page.textContent('#status'),/Злий клоун.*Фігурка клоуна/);
      }
      if (turned) await tap(page,'#rotate');
      const r = await page.locator('[data-cell="'+cell.id+'"]').boundingBox();
      const left = r.x+r.width*x/cell.w, top = r.y+r.height*y/cell.h;
      await page.touchscreen.tap(left+r.width*(turned?b.h:b.w)/cell.w/2,
        top+r.height*(turned?b.w:b.h)/cell.h/2);
      const target = page.locator('.shelved[data-book="'+id+'"]');
      const placed = await target.count() && await target.boundingBox();
      assert.ok(placed && Math.abs(placed.x-left)<.5 && Math.abs(placed.y-top)<.5,
        l.id+' · '+(j+1)+' · '+id+' · '+await page.textContent('#status'));
      steps++;
    }
    assert.ok(await page.isVisible('#result'));
    assert.equal(await page.textContent('#result-stars'),'★★★');
    const record = await page.evaluate(id=>JSON.parse(localStorage.getItem('one-more-book-v1'))[id],l.id);
    assert.equal(record.stars,3);
    assert.equal(record.bonuses,l.cells.flatMap(c=>c.decor??[]).filter(d=>d.bonusBook).length);
    if (i===levels.length-1) {
      assert.match(await page.textContent('#result-title'),/Бібліотеку/);
      await tap(page,'#next');
      assert.ok(await page.isVisible('#home'));
      break;
    }
    await tap(page,'#next');
    assert.equal(await page.locator('dialog[open]').count(),0);
  }
  await page.reload();
  await page.waitForSelector('#home');
  assert.match(await page.textContent('#progress'),/50\/50.*150\/150.*83\/83/);
  await page.tap('#choose-level');
  assert.equal(await page.locator('.level-card:enabled').count(),50);
  assert.equal(await page.locator('.level-card[aria-current]').locator('b').textContent(),'50');
  const close = await page.locator('#map-close').boundingBox();
  assert.ok(close.y>=0 && close.y+close.height<=640);
  await page.locator('.level-card').first().tap();
  assert.equal(await page.inputValue('#levels'),'0');
  await page.selectOption('#levels','1');
  await tap(page,'#tray [data-book="a"]');
  assert.ok(await page.locator('.book.related').count()>0);
  assert.match(await page.textContent('#status'),/×.*Фентезі/);
  console.log(levels.length+' рівнів через дотики · '+steps+' розміщень · усі зірки й бонуси');
}

(async () => {
  const {validate} = await import('./engine.mjs');
  const browser = await chromium.launch({channel:'chrome'});
  try {
    await new Promise(resolve => site.listen(0,'127.0.0.1',resolve));
    const base = 'http://127.0.0.1:'+site.address().port;
    // Chrome не дозволяє встановлення в анонімному режимі browser.newPage().
    const context = await chromium.launchPersistentContext('',{channel:'chrome',
      viewport:{width:360,height:640},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    try { await checkInstall(context,base+'/book-puzzle/'); }
    finally { await context.close(); }
    const source = await pageFor(browser);
    await source.goto(base+'/source/index.html');
    await source.tap('#help');
    await source.tap('#rules-close');
    await source.tap('#choose-level');
    assert.equal(await source.locator('.level-card:disabled').count(),49);
    await source.tap('#map-close');
    await source.tap('#start');
    await gesture(source);
    await source.evaluate(()=>localStorage.setItem('one-more-book-v1','{"first":true}'));
    await source.reload();
    await source.tap('#start');
    assert.equal(await source.inputValue('#levels'),'1');
    const oldProgress = Object.fromEntries(campaign.levels.slice(0,30).map((l,i) =>
      [l.id,{scoring:'grouping',stars:1+i%3,bonuses:l.cells.flatMap(c=>c.decor??[]).filter(d=>d.bonusBook).length}]));
    await source.evaluate(data=>localStorage.setItem('one-more-book-v1',JSON.stringify(data)),oldProgress);
    await source.reload();
    await source.tap('#choose-level');
    assert.equal(await source.locator('.level-card:enabled').count(),31);
    await source.tap('.level-card[aria-current]');
    assert.equal(await source.inputValue('#levels'),'30');
    assert.equal(await source.textContent('#title'),campaign.levels[30].title);
    await source.selectOption('#levels','3');
    const forest = source.locator('#tray [data-book="forest"]');
    await forest.tap();
    await source.tap('#rotate');
    const plant = source.locator('.aiming .decor');
    const grid = await plant.evaluate(el=>{
      const step = parseFloat(getComputedStyle(el).getPropertyValue('--step'));
      const rect = el.getBoundingClientRect();
      return [Math.round(rect.width/step),Math.round(rect.height/step),
        getComputedStyle(el,'::after').backgroundSize];
    });
    assert.deepEqual(grid.slice(0,2),[3,7]);
    assert.match(grid[2],/px .*px, .*px .*px, contain/);
    const start = await center(source,'#tray [data-book="forest"]');
    const wide = await source.locator('[data-cell="wide"]').boundingBox();
    await source.mouse.move(start.x,start.y);
    await source.mouse.down();
    await source.mouse.move(wide.x+wide.width*8/13,wide.y+wide.height*6/12,{steps:5});
    await source.waitForSelector('.decor.blocked');
    assert.match(await source.textContent('#status'),/декор/);
    await source.mouse.up();
    assert.equal(await source.locator('.blocked').count(),0);
    assert.equal(await forest.count(),1);
    assert.deepEqual(await source.evaluate(()=>JSON.parse(localStorage.getItem('one-more-book-v1'))),oldProgress);
    await source.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}}));
    await source.reload();
    await source.waitForSelector('#storage-warning');
    await source.tap('#start');
    assert.equal(await source.inputValue('#levels'),'0');
    await source.close();
    const page = await pageFor(browser);
    await page.goto(base+'/book-puzzle/');
    await page.tap('#start');
    await play(page,validate(campaign));
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    site.close();
  }
})().catch(e=>{ console.error(e); process.exitCode=1; });
