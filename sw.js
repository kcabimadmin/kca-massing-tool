// Works offline once loaded. Always tries the network first, so a new version shows straight away,
// and an expired sign-in goes to the login page. Sign-in pages are never kept.
const CACHE = 'kca-massing-tool';
const FILES = ['./', 'icon.svg', 'css/app.css', 'js/main.js', 'js/view.js', 'js/model.js', 'js/geom.js',
  'js/snap.js', 'js/notes.js', 'js/restrict.js', 'js/types.js', 'js/dxf.js', 'js/dxfw.js', 'lib/three.module.js', 'lib/three.core.js', 'lib/orbit.js'];
FILES.push('js/pin.js', 'js/keep.js');
FILES.push('js/stage.js', 'css/stage.css');
FILES.push('js/imp.js', 'js/pic.js'); // lib/pdf*.mjs is kept once a PDF is loaded
FILES.push('js/site.js');
FILES.push('js/cube.js', 'css/cube.css');
FILES.push('js/sun.js', 'js/sunpos.js', 'js/geo.js', 'js/hours.js', 'js/sunw.js');
FILES.push('js/ctx.js', 'js/space.js', 'js/shade.js', 'js/vsc.js', 'js/vscw.js');
FILES.push('js/sheet.js', 'js/pdf.js', 'css/sheet.css');
FILES.push('js/cam.js', 'js/views.js', 'css/views.css');
FILES.push('js/pres.js', 'css/pres.css', 'js/web.js', 'web/page.html', 'lib/three.web.js', 'js/pack.js', 'js/pageview.js', 'js/looks.js', 'web/view.html');
FILES.push('js/forma.js', 'js/terr.js', 'js/seat.js', 'js/src.js');
FILES.push('js/bng.js', 'js/ostn.js', 'js/parcels.js', 'js/area.js', 'js/trees.js');
FILES.push('js/crop.js', 'js/section.js', 'js/secs.js');
FILES.push('js/skview.js', 'js/mview.js', 'js/mtree.js', 'tex/panel.jpg', 'tex/balsa1.jpg', 'tex/balsa2.jpg', 'tex/balsa3.jpg', 'tex/balsa4.jpg', 'tex/balsa5.jpg');
FILES.push('js/orig.js', 'js/exp.js', 'js/expui.js', 'js/zip.js', 'js/rhino.js', 'js/rhinow.js', 'lib/clip.js'); // the Rhino library (lib/rhino3dm.*, 4 MB) is kept once used

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true }))
    || (e.request.mode === 'navigate' && await caches.match('./')) || Response.error()));
});
