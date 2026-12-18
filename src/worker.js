const json = (d, status = 200) => Response.json(d, { status, headers: { 'cache-control': 'no-store' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname, m = req.method;

    if (p === '/api/list') {
      const items = [];
      let cursor;
      do {
        const page = await env.BUCKET.list({ prefix: 'meta/', cursor });
        for (const o of page.objects) {
          const f = await env.BUCKET.get(o.key);
          if (f) items.push(await f.json());
        }
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return json(items.sort((a, b) => b.date - a.date));
    }

    if (p.startsWith('/audio/')) {
      const id = p.slice(7);
      const meta = await env.BUCKET.get('meta/' + id);
      if (!meta) return new Response('Not found', { status: 404 });
      const info = await meta.json();
      const size = info.size;
      const h = new Headers({ 'content-type': info.type, 'accept-ranges': 'bytes' });
      if (url.searchParams.has('dl'))
        h.set('content-disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(info.title + info.ext));
      const r = /bytes=(\d+)-(\d*)/.exec(req.headers.get('range') || '');
      let start = 0, end = size - 1, status = 200;
      if (r) {
        start = +r[1];
        if (r[2]) end = Math.min(+r[2], end);
        if (start > end) return new Response(null, { status: 416 });
        status = 206;
        h.set('content-range', `bytes ${start}-${end}/${size}`);
      }
      const file = await env.BUCKET.get('audio/' + id, r ? { range: { offset: start, length: end - start + 1 } } : {});
      if (!file) return new Response('Not found', { status: 404 });
      h.set('content-length', end - start + 1);
      return new Response(file.body, { status, headers: h });
    }

    // من هنا وطالع: لصاحبة الموقع فقط
    if (!env.ADMIN_PASSWORD || decodeURIComponent(req.headers.get('x-pass') || '') !== env.ADMIN_PASSWORD)
      return json({ error: 'unauthorized' }, 401);

    if (p === '/api/check') return json({ ok: true });

    if (p === '/api/start' && m === 'POST') {
      const { type } = await req.json();
      const id = crypto.randomUUID();
      const up = await env.BUCKET.createMultipartUpload('audio/' + id, { httpMetadata: { contentType: type } });
      return json({ id, uploadId: up.uploadId });
    }

    const id = url.searchParams.get('id'), uploadId = url.searchParams.get('uploadId');

    if (p === '/api/part' && m === 'PUT') {
      const up = env.BUCKET.resumeMultipartUpload('audio/' + id, uploadId);
      return json(await up.uploadPart(+url.searchParams.get('n'), req.body));
    }

    if (p === '/api/finish' && m === 'POST') {
      const { parts, meta } = await req.json();
      const up = env.BUCKET.resumeMultipartUpload('audio/' + id, uploadId);
      const obj = await up.complete(parts);
      await env.BUCKET.put('meta/' + id, JSON.stringify({ ...meta, id, size: obj.size, date: Date.now() }));
      return json({ ok: true });
    }

    if (p === '/api/delete' && m === 'DELETE') {
      await env.BUCKET.delete(['audio/' + id, 'meta/' + id]);
      return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  }
};
