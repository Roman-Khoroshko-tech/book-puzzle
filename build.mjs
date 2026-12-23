import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {validate} from './engine.mjs';

const url = name => new URL(name,import.meta.url);
const read = name => readFileSync(url(name),'utf8').replaceAll('\r\n','\n');
const inlineJson = value => JSON.stringify(value).replaceAll('<','\\u003c');
const pack = JSON.parse(read('levels.json'));
validate(pack);
const data = inlineJson(pack);

// Автономні входи використовують лише локальні іменовані імпорти без псевдонімів.
function bundle(entry) {
  const modules = new Map(), visiting = new Set();
  function visit(name) {
    if (visiting.has(name)) throw Error('Циклічний імпорт у '+name);
    if (modules.has(name)) return modules.get(name).names;
    visiting.add(name);
    const source = read(name);
    const names = new Set([...source.matchAll(/^export (?:const|function) (\w+)/gm)].map(m => m[1]));
    const code = source.replace(/^import\s*\{([\w,\s]+)\}\s*from\s*['"]\.\/([\w-]+\.mjs)['"];?\r?\n/gm,
      (_,symbols,file) => {
        const provided = visit(file);
        for (const key of symbols.split(',').map(s => s.trim()).filter(Boolean))
          if (!provided.has(key)) throw Error(file+' не експортує '+key);
        return '';
      }).replace(/^export (?=const |function )/gm,'');
    if (/^\s*(import|export)\b|<\/script/im.test(code))
      throw Error('Непідтримана конструкція у '+name);
    visiting.delete(name);
    modules.set(name,{code,names});
    return names;
  }
  visit(entry);
  return [...modules.values()].map(m => m.code).join('\n');
}

function insert(html,marker,value) {
  if (html.split(marker).length !== 2) throw Error('Очікується одна точка вставки '+marker);
  return html.replace(marker,() => value);
}
function inlineAssets(source) {
  return source.replace(/\.\/(assets\/[\w-]+\.(png|webp|svg))/g,(_,file,ext) => {
    const mime = ext==='svg' ? 'svg+xml' : ext;
    return 'data:image/'+mime+';base64,'+readFileSync(url(file)).toString('base64');
  });
}
function page(template,name,extra='') {
  let withStyles = inlineAssets(template);
  const sheets = name==='app' ? ['style','ambience','bindings','controls'] : ['editor'];
  for (const sheet of sheets) {
    let source = read(sheet+'.css');
    if (sheet==='style' || sheet==='editor') source = insert(source,'@import "./decor.css";',read('decor.css'));
    withStyles = insert(withStyles,'<link rel="stylesheet" href="./'+sheet+'.css">',
      '<style>\n'+inlineAssets(source)+'\n</style>');
  }
  return insert(withStyles,'<script type="module" src="./'+name+'.mjs"></script>',
    extra+'<script type="module">\n'+bundle(name+'.mjs')+'\n</script>');
}
const html = page(read('index.html'),'app',
  '<script type="application/json" id="level-data">'+data+'</script>\n');
const editor = insert(page(read('editor-template.html'),'editor'),'<!-- EDITOR_DATA -->',
  '<script type="application/json" id="editor-levels">'+data+'</script>\n'+
  '<script type="application/json" id="editor-game">'+inlineJson(html)+'</script>');

for (const [name,content] of [['play.html',html],['editor.html',editor]]) {
  if (process.argv.includes('--check')) {
    if (read(name)!==content) throw Error('Застаріла збірка '+name+'. Запусти node build.mjs');
  } else writeFileSync(url(name),content);
}
if (process.argv.includes('--pages')) {
  // Мобільне встановлення доступне тільки на сайті. Файли гри й редактора автономні.
  const head = `<link rel="manifest" href="./manifest.webmanifest">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<link rel="apple-touch-icon" href="./assets/icon-180.png" sizes="180x180">`;
  const site = insert(html.replace(/<link rel="apple-touch-icon" [^>]+>/,head),
    '</body>','<script type="module">\n'+read('install.mjs')+'\n</script>\n</body>');
  const files = {'index.html':site,'manifest.webmanifest':read('manifest.webmanifest')};
  for (const size of [180,192,512]) {
    const path = 'assets/icon-'+size+'.png';
    files[path] = readFileSync(url(path));
  }
  mkdirSync(url('_site/assets/'),{recursive:true});
  const checksums = {};
  for (const [path,content] of Object.entries(files)) {
    checksums[path] = 'sha256-'+createHash('sha256').update(content).digest('base64');
    writeFileSync(url('_site/'+path),content);
  }
  const version = createHash('sha256').update(JSON.stringify(checksums)).digest('hex');
  const worker = insert(read('sw.js'),'/* PRECACHE */ {}',JSON.stringify(checksums));
  writeFileSync(url('_site/sw.js'),insert(worker,'/* VERSION */',version));
  writeFileSync(url('_site/.nojekyll'),'');
}
