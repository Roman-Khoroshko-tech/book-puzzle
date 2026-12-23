// Збірка Pages підставляє контрольні суми всіх ресурсів одного випуску.
const files = /* PRECACHE */ {};
const scope = self.registration.scope;
const prefix = 'book-puzzle:'+scope+':';
const cacheName = prefix+'/* VERSION */';
const resources = new Map(Object.entries(files).map(([path,integrity])=>[new URL(path,scope).href,integrity]));

self.addEventListener('install',event=>{
  // Поки весь випуск не завантажився, попередній залишається доступним.
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(
    Array.from(resources,([url,integrity])=>new Request(url,{cache:'reload',integrity}))
  )));
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys = await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith(prefix) && key!==cacheName).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch',event=>{
  if (event.request.method!=='GET') return;
  const url = new URL(event.request.url);
  url.search = url.hash = '';
  const key = url.href===scope ? scope+'index.html' : url.href;
  if (!resources.has(key)) return;
  event.respondWith((async()=>{
    const cache = await caches.open(cacheName);
    return await cache.match(key) ?? fetch(event.request);
  })());
});
