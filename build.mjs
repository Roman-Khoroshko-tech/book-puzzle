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
  const css = '<style>\n'+inlineAssets(insert(read(name==='app'?'style.css':'editor.css'),'@import "./decor.css";',read('decor.css')))+'\n</style>';
  const withStyles = insert(inlineAssets(template),
    '<link rel="stylesheet" href="./'+(name==='app'?'style':'editor')+'.css">',css);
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
  mkdirSync(url('_site/'),{recursive:true});
  writeFileSync(url('_site/index.html'),html);
  writeFileSync(url('_site/.nojekyll'),'');
}
