const V='archive-v6';
const FONT_CSS='https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap';
const A=['./','index.html','core.js','ui.js','data.js','export.js','reports.js','status.js','manage.js','refs.js','app.js','manifest.webmanifest','icon-192.png','icon-512.png'];
const isFont=u=>/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u);
/* الخط يُحمّل مرة واحدة ويُحفظ ليعمل دون إنترنت؛ تعذره لا يوقف التثبيت */
async function saveFont(){try{const c=await caches.open('fonts');const r=await fetch(FONT_CSS);if(!r.ok)return;const css=await r.clone().text();await c.put(FONT_CSS,r);
await Promise.all([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m=>c.add(m[1])));}catch(e){}}
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(A.map(u=>new Request(u,{cache:'reload'})))).then(()=>Promise.race([saveFont(),new Promise(r=>setTimeout(r,4000))])).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('archive-')&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;
e.respondWith(caches.match(e.request,{ignoreSearch:!isFont(e.request.url)}).then(r=>r||fetch(e.request).then(n=>{if(isFont(e.request.url)){const k=n.clone();caches.open('fonts').then(c=>c.put(e.request,k));}return n;})));});
