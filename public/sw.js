const SHELL = 'shell-v1', AUDIO = 'audio-v1';
self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/'])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function audio(req) {
  const url = new URL(req.url);
  const hit = await (await caches.open(AUDIO)).match(url.pathname);
  if (!hit) return fetch(req);
  const blob = await hit.blob();
  const r = /bytes=(\d+)-(\d*)/.exec(req.headers.get('range') || '');
  if (!r) return new Response(blob, { headers: hit.headers });
  const start = +r[1], end = r[2] ? Math.min(+r[2], blob.size - 1) : blob.size - 1;
  return new Response(blob.slice(start, end + 1), { status: 206, headers: {
    'content-type': hit.headers.get('content-type'),
    'content-range': `bytes ${start}-${end}/${blob.size}`,
    'content-length': end - start + 1, 'accept-ranges': 'bytes' } });
}

async function fresh(req) {
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch { return (await c.match(req)) || Response.error(); }
}

self.addEventListener('fetch', e => {
  const p = new URL(e.request.url).pathname;
  if (e.request.method !== 'GET') return;
  if (p.startsWith('/audio/')) {
    if (!new URL(e.request.url).searchParams.has('dl')) e.respondWith(audio(e.request));
  } else if (p === '/' || p === '/api/list') e.respondWith(fresh(e.request));
});
