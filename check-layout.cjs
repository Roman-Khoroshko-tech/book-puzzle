const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const campaign = require('./levels.json');
const url = file => pathToFileURL(path.join(__dirname,file)).href;

async function check(browser) {
  const {FIELD,validate} = await import('./engine.mjs');
  const playable = validate(campaign);
  const errors = [];
  for (const [width,height] of [...FIELD.phones,[1366,768],[568,320],[844,390],
      [320,480],[460,320],[568,250],[720,230]]) {
    const mobile = width<600 || height<540;
    const page = await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile});
    page.setDefaultTimeout(4000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if (m.type()==='error') errors.push(m.text());});
    await page.addInitScript(levels => localStorage.setItem('one-more-book-v1',
      JSON.stringify(Object.fromEntries(levels.map(l=>[l.id,{stars:3,scoring:'grouping'}])))),campaign.levels);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto(url('play.html'));
    await page.waitForSelector('#home[open]');
    const hero = page.locator('#ruska');
    assert.equal(await hero.locator('.drift').count(),4);
    assert.equal(await hero.locator('use[href="#straight-leg"]').count(),2);
    assert.equal(await hero.locator('use[href="#relaxed-arm"]').count(),2);
    assert.equal(await hero.locator('#spell,#aura,.bent-knee').count(),0);
    assert.ok(await hero.evaluate(el=>{
      const frame=el.getBoundingClientRect();
      const animations=el.getAnimations({subtree:true});
      // Після кількох поворотів рамка всієї групи охоплює й порожні кути.
      // Вимірюємо окремі фігури в екранних координатах.
      const pieces=[...el.querySelectorAll('.drift,.levitating :is(path,ellipse,use)')];
      const inFrame=item=>{
        const r=item.getBoundingClientRect();
        // Вертикальний штрих на обкладинці має нульову геометричну ширину.
        return (r.width>0 || r.height>0) && r.left>=frame.left && r.top>=frame.top &&
          r.right<=frame.right && r.bottom<=frame.bottom;
      };
      // За один повільний жест Руська двічі піднімається й опускається.
      for (const a of animations) a.pause();
      const angles=[];
      for (let t=0;t<8000;t+=200) {
        for (const a of animations) a.currentTime=t;
        if (!pieces.every(inFrame)) return false;
        const arm=new DOMMatrix(getComputedStyle(el.querySelector('.shoulder')).transform);
        angles.push(Math.atan2(arm.b,arm.a)*180/Math.PI);
      }
      const arc=Math.max(...angles)-Math.min(...angles);
      if (arc<1 || arc>10) return false;
      return ['.shoulder','.loose-hair','.head-tilt','.feet']
        .every(selector=>el.querySelector(selector).getAnimations().length>0);
    }),`Руська й книжки мають уміщатися в кадр ${width}×${height}`);
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await hero.evaluate(el=>el.getAnimations({subtree:true}).length),0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.click('#start');
    for (const [i,l] of playable.entries()) {
      await page.selectOption('#levels',String(i));
      const result = await page.evaluate(level=>{
        const box = el => el.getBoundingClientRect();
        const rect = selector => box(document.querySelector(selector));
        const wide = document.querySelector('#game').classList.contains('wide');
        const short = document.querySelector('#game').classList.contains('short-wide');
        const zones = short ? ['.level','.workbench'] : wide ? ['.masthead','.level','.workbench'] :
          ['.masthead','.level','#shelf-area','.feedback','.workbench'];
        const messages = [];
        if (wide) {
          const a=rect('#shelf-area'), b=rect('.feedback'), c=rect('.workbench');
          if (short && rect('.masthead').bottom>a.top+.1) messages.push('short');
          if (a.left<0 || a.top<0 || a.bottom>b.top+.1 || b.bottom>innerHeight+.1 ||
              a.right>c.left+.1 || b.right>c.left+.1) messages.push('wide');
        }
        if (document.documentElement.scrollHeight>innerHeight || document.documentElement.scrollWidth>innerWidth)
          messages.push('scroll');
        for (const [n,key] of zones.entries()) {
          const r = rect(key);
          if (r.left<0 || r.right>innerWidth+.1 || r.top<0 || r.bottom>innerHeight+.1 ||
              (n && r.top<rect(zones[n-1]).bottom-.1)) messages.push(key);
        }
        for (const [child,parent] of [['#cabinet','#shelf-area'],['#tray','.workbench'],
          ['.actions','.workbench'],['#levels','#game'],['#hint','.level']]) {
          const a = rect(child), b = rect(parent);
          if (a.left<b.left-1 || a.top<b.top-1 || a.right>b.right+1 || a.bottom>b.bottom+1) messages.push(child);
        }
        for (const key of ['#title','#hint']) {
          const el = document.querySelector(key);
          if (el.scrollHeight>el.clientHeight+1) messages.push(key+' truncated');
        }
        const tray = rect('#tray');
        for (const button of document.querySelectorAll('#tray .book')) {
          const r = box(button), b = level.books.find(b=>b.id===button.dataset.book);
          if (r.width<=0 || r.height<=0 || r.top<tray.top || r.bottom>tray.bottom || r.left<tray.left || r.right>tray.right ||
              Math.abs(r.width/b.w-r.height/b.h)>.1) messages.push(b.id);
        }
        for (const s of document.querySelectorAll('[data-cell]')) {
          const r = box(s), c = level.cells.find(c=>c.id===s.dataset.cell);
          if (Math.abs(r.width/c.w-r.height/c.h)>.1) messages.push(c.id);
          const decor = s.querySelectorAll('.decor');
          if (decor.length!==(c.decor?.length ?? 0)) messages.push('Кількість прикрас');
          for (const [i,el] of decor.entries()) {
            const d = c.decor[i], a = box(el), art = getComputedStyle(el,'::after');
            const encoded = art.backgroundImage.match(/^url\("data:image\/svg\+xml;base64,([^"]+)"\)/);
            const svg = encoded && new DOMParser().parseFromString(atob(encoded[1]),'image/svg+xml').documentElement;
            const view = svg?.viewBox?.baseVal;
            if (Math.abs(a.width-d.w*r.width/c.w)>.1 || Math.abs(a.height-d.h*r.height/c.h)>.1 ||
                Math.abs(a.left-r.left-d.x*r.width/c.w)>.1 || Math.abs(a.top-r.top-d.y*r.height/c.h)>.1 ||
                art.backgroundSize.split(',')[0]!=='contain' || getComputedStyle(el).boxShadow==='none' ||
                !view || svg.getAttribute('preserveAspectRatio')!=='xMidYMax meet' ||
                (d.h>3*d.w && view.height<3*view.width) || (d.w>=2*d.h && view.width<=view.height))
              messages.push('Декор '+d.icon);
          }
        }
        for (const el of document.querySelectorAll('.actions button'))
          if (box(el).height<44 || box(el).bottom>innerHeight) messages.push(el.id);
        return messages;
      },l);
      assert.deepEqual(result,[],width+' '+l.id+' '+result);
    }
    if (mobile) {
      await page.selectOption('#levels','0');
      await page.tap('#tray [data-book="a"]');
      await page.tap('#rotate');
      await page.waitForSelector('#tray .turned');
      await page.tap('#rotate');
      const shelf = await page.locator('[data-cell="top"]').boundingBox();
      await page.touchscreen.tap(shelf.x+shelf.width/8,shelf.y+shelf.height*7/11);
      await page.waitForSelector('.shelved');
      await page.tap('#undo');
      assert.equal(await page.locator('.shelved').count(),0);
    }
    if (width===390) {
      await page.addStyleTag({content:'body {padding: 25px 8px 30px 8px}'});
      await page.setViewportSize({width,height:640});
      await page.waitForFunction(()=>document.getElementById('game').clientHeight===585);
      const r = await page.locator('#game').boundingBox();
      assert.ok(r.y>=25 && r.y+r.height<=610 && r.x>=8 && r.x+r.width<=382);
    }
    console.log(width,height,playable.length,'levels OK');
    await page.close();
  }
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if (m.type()==='error') errors.push(m.text());});
  await page.goto(url('editor.html'));
  await page.locator('#shelves > .card').first().locator('.geometry input').first().fill('99');
  assert.equal(await page.locator('#shelves input').first().inputValue(),'12');
  await page.click('#undo');
  await page.locator('#shelves > .card').first().locator('.arrows button').nth(3).click();
  assert.equal(await page.locator('#shelves input').first().inputValue(),'1');
  await page.click('#undo');
  await page.locator('#shelves .card .card .arrows button').nth(1).click();
  assert.equal(await page.locator('#shelves .card .card input').nth(1).inputValue(),'3');
  await page.click('#undo');
  await page.click('#new');
  await page.click('#add-shelf');
  await page.locator('#shelves > .card').nth(1).locator('.geometry input').nth(3).fill('6');
  assert.match(await page.textContent('#shape'),/полиць – 1/);
  await page.locator('#books .arrows button').nth(3).click();
  await page.keyboard.press('ArrowRight');
  await page.locator('#books .arrows button').last().click();
  assert.equal(await page.locator('.book-plan').count(),1);
  await page.uncheck('#show-books');
  assert.equal(await page.locator('.book-plan').count(),0);
  await page.reload();
  await page.click('#design');
  await page.check('#show-books');
  const current = await page.evaluate(()=>JSON.parse(localStorage.getItem('one-more-book-editor-v1')).pack.levels.at(-1));
  assert.deepEqual(current.books[0].preview,{x:2,y:0,turned:true});
  await page.click('#test');
  const game = page.frameLocator('#test-frame');
  await game.locator('.compound').waitFor();
  for (const [i,[w,h]] of FIELD.phones.entries()) {
    await page.selectOption('#phone',String(i));
    const frame = await (await page.locator('#test-frame').elementHandle()).contentFrame();
    await frame.waitForFunction(([w,h])=>innerWidth===w && innerHeight===h,[w,h]);
    // Дочекаймося компонування шафи й сумки після спрацювання ResizeObserver.
    await frame.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  }
  // Playwright's frame locator returns unscaled child coordinates for a transformed iframe.
  const outer = await page.locator('#test-frame').boundingBox();
  const scale = outer.width / FIELD.phones.at(-1)[0];
  async function tapFrame(selector,y) {
    const point = await game.locator(selector).first().evaluate((el,fraction)=>{
      const rect = el.getBoundingClientRect();
      return [rect.left+rect.width/2,rect.top+rect.height*fraction];
    },y);
    await page.mouse.click(outer.x+point[0]*scale,outer.y+point[1]*scale);
  }
  await tapFrame('#tray .book',.5);
  await tapFrame('.segment',.65);
  await game.locator('.shelved').waitFor();
  await page.click('#close-preview');
  await page.click('#new');
  await page.locator('#shelves input').nth(2).fill('24');
  for (let n=0;n<10;n++) await page.click('#add-book');
  await page.click('#test');
  await page.selectOption('#phone','0');
  await game.locator('#next-page:not([disabled])').waitFor();
  await game.locator('#next-page').evaluate(button=>button.click());
  await game.locator('#prev-page:not([disabled])').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Editor and composite shelf OK');
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try { await check(browser); } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
