import { test, expect } from '@playwright/test';
import { createRelay } from '../relay/worker.js';
import { fixture } from './fixtures.js';

const origin = 'https://ur8us.github.io';
const endpoint = 'https://relay.example.test';
const request = (hash, options = {}) => new Request(`${endpoint}/firmware/${hash}`, {
  method: 'POST', headers: { Origin: origin }, ...options,
});

async function setup({ timeout, upstream, manifestEdit } = {}) {
  const f = await fixture(); f.manifest.releases[1].sha256 = '3'.repeat(64); const calls = [];
  if (manifestEdit) manifestEdit(f.manifest);
  const relay = createRelay({ timeout, fetcher: async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('releases.json')) return Response.json(f.manifest);
    return upstream ? upstream(options) : new Response(f.bytes);
  } });
  return { ...f, relay, calls, hash: f.manifest.releases[0].sha256 };
}

test('relay fetches on demand for each request and returns uncached CORS bytes', async () => {
  const f = await setup();
  expect(f.calls).toEqual([]);
  for (let i = 0; i < 2; i++) {
    const response = await f.relay(request(f.hash));
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(f.bytes);
  }
  expect(f.calls.map(c => c.url)).toEqual([
    `${origin}/rigexpert-matchday/data/releases.json`, f.manifest.releases[0].url,
    `${origin}/rigexpert-matchday/data/releases.json`, f.manifest.releases[0].url,
  ]);
  expect(f.calls.every(c => c.options.cache === 'no-store' && c.options.redirect === 'manual' && c.options.credentials === 'omit')).toBe(true);
});
for (const options of [{ method: 'GET', headers: { Origin: origin } }, { headers: {} }, { headers: { Origin: 'https://other.example' } }]) {
  test(`relay rejects requests outside the installation path ${JSON.stringify(options)}`, async () => {
    const f = await setup(); const response = await f.relay(request(f.hash, options));
    expect([403, 405]).toContain(response.status); expect(f.calls).toEqual([]);
  });
}
test('health and preflight never fetch firmware', async () => {
  const f = await setup();
  expect((await f.relay(new Request(endpoint))).status).toBe(200);
  const preflight = await f.relay(request(f.hash, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } }));
  expect(preflight.status).toBe(204); expect(preflight.headers.get('Access-Control-Allow-Methods')).toBe('POST');
  expect(f.calls).toEqual([]);
});
test('caller cannot supply arbitrary upstream URLs or query parameters', async () => {
  const f = await setup();
  for (const path of ['/firmware/https://example.com/image.bin', `/firmware/${f.hash}?url=https://example.com`]) {
    expect((await f.relay(new Request(endpoint + path, { method: 'POST', headers: { Origin: origin } }))).status).toBe(404);
  }
  expect(f.calls).toEqual([]);
});
test('unknown and unvalidated hardware images are not fetched', async () => {
  const f = await setup();
  for (const hash of ['0'.repeat(64), f.manifest.releases[1].sha256]) {
    expect((await f.relay(request(hash))).status).toBe(404);
  }
  expect(f.calls.every(c => c.url.endsWith('releases.json'))).toBe(true);
});
for (const problem of ['stale', 'url', 'family']) {
  test(`relay rejects ${problem} manifest before fetching a package`, async () => {
    const f = await setup({ manifestEdit: m => {
      if (problem === 'stale') m.checkedAt = '2000-01-01T00:00:00Z';
      if (problem === 'url') m.releases[0].url = 'https://example.com/image.bin';
      if (problem === 'family') m.releases[0].magic = 0;
    } });
    expect((await f.relay(request(f.hash))).status).toBe(502); expect(f.calls).toHaveLength(1);
  });
}
for (const status of [302, 404, 500]) {
  test(`upstream HTTP ${status} is rejected without following redirects`, async () => {
    const f = await setup({ upstream: () => new Response(null, { status, headers: { Location: 'https://example.com' } }) });
    expect((await f.relay(request(f.hash))).status).toBe(502);
    expect(f.calls).toHaveLength(2); expect(f.calls[1].options.redirect).toBe('manual');
  });
}
for (const size of [1, 2001]) {
  test(`wrong-length upstream body ${size} fails the stream`, async () => {
    const f = await setup({ upstream: () => new Response(new Uint8Array(size)) });
    const response = await f.relay(request(f.hash));
    await expect(response.arrayBuffer()).rejects.toThrow();
  });
}
test('client cancellation cancels the upstream stream and aborts its request', async () => {
  let cancelled = false, signal;
  const f = await setup({ upstream: options => {
    signal = options.signal;
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  } });
  const response = await f.relay(request(f.hash)); await response.body.cancel();
  expect(cancelled).toBe(true); expect(signal.aborted).toBe(true);
});
test('incoming request abort releases a pending upstream transfer', async () => {
  let cancelled = false;
  const f = await setup({ upstream: () => new Response(new ReadableStream({ cancel() { cancelled = true; } })) });
  const controller = new AbortController();
  const response = await f.relay(request(f.hash, { signal: controller.signal, headers: { Origin: origin } }));
  controller.abort(); await expect(response.arrayBuffer()).rejects.toThrow(); expect(cancelled).toBe(true);
});
test('timeout stops an unfinished transfer', async () => {
  let cancelled = false;
  const f = await setup({ timeout: 25, upstream: () => new Response(new ReadableStream({ cancel() { cancelled = true; } })) });
  const response = await f.relay(request(f.hash));
  await expect(response.arrayBuffer()).rejects.toThrow(); expect(cancelled).toBe(true);
});
test('concurrency limit is released after clients cancel', async () => {
  const f = await setup({ upstream: () => new Response(new ReadableStream()) });
  const responses = await Promise.all(Array.from({ length: 8 }, () => f.relay(request(f.hash))));
  expect(responses.every(r => r.status === 200)).toBe(true);
  expect((await f.relay(request(f.hash))).status).toBe(503);
  await Promise.all(responses.map(r => r.body.cancel()));
  const response = await f.relay(request(f.hash)); expect(response.status).toBe(200); await response.body.cancel();
});
