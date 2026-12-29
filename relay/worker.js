import { freshness, MATCH, validateManifest } from '../src/domain.js';

const ORIGIN = 'https://ur8us.github.io';
const MANIFEST = `${ORIGIN}/rigexpert-matchday/data/releases.json`;
const NO_STORE = {
  'Cache-Control': 'no-store, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

// Request-local streams only: no files, buckets, cache API or retained firmware buffers.
export function createRelay({ fetcher = fetch, timeout = 60_000 } = {}) {
  let active = 0;
  return async request => {
    const url = new URL(request.url), origin = request.headers.get('Origin');
    const headers = { ...NO_STORE, Vary: 'Origin' };
    if (origin === ORIGIN) headers['Access-Control-Allow-Origin'] = ORIGIN;
    const reply = (status, error) => Response.json({ error }, { status, headers });
    if (url.pathname === '/' && request.method === 'GET')
      return Response.json({ service: 'MATCHDAY firmware relay', storage: 'none' }, { headers });
    if (origin !== ORIGIN) return reply(403, 'Use the MATCHDAY updater to request firmware.');
    const match = /^\/firmware\/([a-f0-9]{64})$/.exec(url.pathname);
    if (!match || url.search) return reply(404, 'Unknown firmware request.');
    if (request.method === 'OPTIONS') return new Response(null, {
      status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '0' },
    });
    if (request.method !== 'POST') return reply(405, 'Firmware is requested by the updater when an installation starts.');
    if (active >= 8) return reply(503, 'The relay is busy. Please try again shortly.');
    active++;
    const abort = new AbortController();
    let reader, output, finished = false;
    const cleanup = () => { clearTimeout(timer); request.signal.removeEventListener('abort', stop); active--; };
    const stop = () => {
      if (finished) return;
      finished = true; abort.abort();
      void reader?.cancel().catch(() => {});
      output?.error(new Error('Firmware transfer stopped. Please retry.'));
      cleanup();
    };
    const timer = setTimeout(stop, timeout);
    request.signal.addEventListener('abort', stop, { once: true });
    const options = { signal: abort.signal, redirect: 'manual', cache: 'no-store', credentials: 'omit',
      headers: { 'User-Agent': 'MATCHDAY firmware relay', 'Cache-Control': 'no-cache', Pragma: 'no-cache' } };
    try {
      if (request.signal.aborted) { stop(); return reply(408, 'The firmware request was cancelled.'); }
      const metadata = await fetcher(MANIFEST, options);
      if (metadata.status !== 200 || !metadata.body) { await metadata.body?.cancel(); throw new Error('metadata'); }
      reader = metadata.body.getReader();
      const buffer = new Uint8Array(256_000); let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (length + value.length > buffer.length) throw new Error('metadata size');
        buffer.set(value, length); length += value.length;
      }
      reader.releaseLock(); reader = null;
      const manifest = validateManifest(JSON.parse(new TextDecoder().decode(buffer.subarray(0, length))));
      if (!freshness(manifest)) throw new Error('stale metadata');
      const release = [...manifest.releases, ...(manifest.archives || [])].find(r => r.sha256 === match[1]);
      if (!release || !MATCH.revisions[release.revision]?.flashEnabled) {
        stop(); return reply(404, 'This firmware is not available for browser installation. Refresh the updater.');
      }
      if (finished) throw new Error('cancelled');
      const upstream = await fetcher(release.url, options);
      if (upstream.status !== 200 || !upstream.body) { await upstream.body?.cancel(); throw new Error('upstream'); }
      reader = upstream.body.getReader(); length = 0;
      if (finished) { await reader.cancel(); throw new Error('cancelled'); }
      const body = new ReadableStream({
        start(controller) { output = controller; },
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (finished) return;
            if (done) {
              if (length !== release.size) throw new Error('truncated');
              finished = true; reader.releaseLock(); reader = null;
              controller.close(); cleanup(); return;
            }
            length += value.length;
            if (length > release.size) throw new Error('oversized');
            controller.enqueue(value);
          } catch { stop(); }
        },
        async cancel() {
          if (finished) return;
          finished = true; abort.abort(); cleanup();
          try { await reader.cancel(); } catch { /* Upstream may already be closed. */ }
          reader.releaseLock(); reader = null;
        },
      });
      return new Response(body, { headers: { ...headers, 'Content-Type': 'application/octet-stream' } });
    } catch {
      stop(); return reply(502, 'The official firmware could not be loaded. Please try again. No firmware has been written.');
    }
  };
}

export default { fetch: createRelay() };
