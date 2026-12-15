import {readFileSync,writeFileSync} from 'node:fs';

const read = name => readFileSync(new URL(name,import.meta.url),'utf8');
const css = read('style.css');
const data = read('levels.json').replaceAll('<','\\u003c');
const engine = read('engine.mjs').replace(/^export /gm,'');
const app = read('app.mjs').replace(/^import[^\n]*\n/,'');
const html = read('index.html')
  .replace('<link rel="stylesheet" href="./style.css">',() => '<style>\n'+css+'\n</style>')
  .replace('<script type="module" src="./app.mjs"></script>',() =>
    '<script type="application/json" id="level-data">'+data+'</script>\n'+
    '<script type="module">\n'+engine+'\n'+app+'\n</script>');
writeFileSync(new URL('play.html',import.meta.url),html);

const inlineJson = value => JSON.stringify(value).replaceAll('<','\\u003c');
const editor = read('editor-template.html')
  .replace('<link rel="stylesheet" href="./editor.css">',() => '<style>\n'+read('editor.css')+'\n</style>')
  .replace('<!-- EDITOR_DATA -->',() =>
    '<script type="application/json" id="editor-levels">'+data+'</script>\n'+
    '<script type="application/json" id="editor-game">'+inlineJson(html)+'</script>')
  .replace('<script type="module" src="./editor.mjs"></script>',() =>
    '<script type="module">\n'+engine+'\n'+read('editor.mjs').replace(/^import[^\n]*\n/,'')+'\n</script>');
writeFileSync(new URL('editor.html',import.meta.url),editor);
