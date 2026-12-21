import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SnyderApi,
  SnyderApiError,
  createSnyderApi,
  getFriendlyErrorMessage,
  isSnyderApiError,
  resolveProvider,
  toProxyUrl
} from '../dist/index.js';

function mockFetch(handler) {
  const calls = [];
  const impl = (async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(url);
  });
  return { fetch: impl, calls };
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers }
  });
}

test('resolveProvider menerima alias anime/donghua', () => {
  assert.equal(resolveProvider('anime'), 'otakudesu');
  assert.equal(resolveProvider('DONGHUA'), 'donghive');
  assert.equal(resolveProvider('otakudesu'), 'otakudesu');
  assert.throws(() => resolveProvider('lainnya'), (error) =>
    isSnyderApiError(error) && error.code === 'VALIDATION_ERROR'
  );
});

test('url() membangun path dan query yang benar', () => {
  const api = createSnyderApi({ baseUrl: 'https://api.test/' });
  assert.equal(api.url('anime', 'search', { q: 'one piece', page: 2 }),
    'https://api.test/api/stream/otakudesu/search?q=one+piece&page=2');
  assert.equal(api.url('donghua', 'home'), 'https://api.test/api/stream/donghive/home');
});

test('search() mengembalikan data dan meneruskan envelope lengkap', async () => {
  const { fetch: fetchImpl, calls } = mockFetch(() =>
    json({ ok: true, status: true, source: 'otakudesu', data: { animeList: [{ title: 'Tokyo Revengers' }] }, error: null, meta: { provider: 'otakudesu' } })
  );
  const api = new SnyderApi({ baseUrl: 'https://api.test', fetch: fetchImpl });
  const envelope = await api.search('anime', { q: 'tokyo' });

  assert.equal(calls[0].url, 'https://api.test/api/stream/otakudesu/search?q=tokyo');
  assert.equal((calls[0].init.headers).Accept, 'application/json');
  assert.equal(envelope.data.animeList[0].title, 'Tokyo Revengers');
  assert.equal(envelope.meta.provider, 'otakudesu');
});

test('search() menolak query kosong tanpa memanggil jaringan', async () => {
  const { fetch: fetchImpl, calls } = mockFetch(() => json({}));
  const api = new SnyderApi({ fetch: fetchImpl });
  await assert.rejects(api.search('anime', { q: '   ' }), (error) =>
    isSnyderApiError(error) && error.code === 'VALIDATION_ERROR'
  );
  assert.equal(calls.length, 0);
});

test('episode() dan server() memakai cache no-store', async () => {
  const { fetch: fetchImpl, calls } = mockFetch((url) => {
    if (url.includes('/episode')) {
      return json({ ok: true, data: { details: { title: 'Ep 1' } }, error: null, meta: {} });
    }
    return json({ ok: true, data: { url: 'https://player.test/e/1' }, error: null, meta: {} });
  });
  const api = new SnyderApi({ fetch: fetchImpl });
  const episode = await api.episode('anime', { id: 'ep-1' });
  assert.equal(episode.details.title, 'Ep 1');
  assert.equal(calls[0].init?.cache, 'no-store');

  const server = await api.server('anime', { id: 'srv-1' });
  assert.equal(server.url, 'https://player.test/e/1');
  assert.equal(calls[1].init?.cache, 'no-store');
});

test('error envelope 429 menjadi SnyderApiError dengan retryAfterSeconds', async () => {
  const { fetch: fetchImpl } = mockFetch(() =>
    json(
      { ok: false, status: false, source: null, data: null, error: { code: 'RATE_LIMITED', message: 'Terlalu banyak permintaan.', details: { bucket: 'api', limit: 180 } }, meta: {} },
      429,
      { 'retry-after': '30' }
    )
  );
  const api = new SnyderApi({ fetch: fetchImpl });
  await assert.rejects(api.home('anime'), (error) => {
    assert.ok(error instanceof SnyderApiError);
    assert.equal(error.code, 'RATE_LIMITED');
    assert.equal(error.httpStatus, 429);
    assert.equal(error.retryAfterSeconds, 30);
    assert.equal(error.isRateLimited, true);
    assert.equal(error.details?.bucket, 'api');
    return true;
  });
});

test('respons non-JSON dan kegagalan jaringan dipetakan ke kode yang jelas', async () => {
  const htmlFetch = mockFetch(() => new Response('<html>error</html>', { status: 502, headers: { 'content-type': 'text/html' } }));
  const api = new SnyderApi({ fetch: htmlFetch.fetch });
  await assert.rejects(api.home('anime'), (error) =>
    isSnyderApiError(error) && error.code === 'PARSE_FAILED' && error.httpStatus === 502
  );

  const downFetch = (async () => {
    throw new TypeError('fetch failed');
  });
  const api2 = new SnyderApi({ fetch: downFetch });
  await assert.rejects(api2.home('anime'), (error) =>
    isSnyderApiError(error) && error.code === 'NETWORK_ERROR'
  );
});

test('HTTP error tanpa envelope memakai kode dari status', async () => {
  const { fetch: fetchImpl } = mockFetch(() => new Response('not found', { status: 404 }));
  const api = new SnyderApi({ fetch: fetchImpl });
  await assert.rejects(api.detail('anime', { id: 'x' }), (error) =>
    isSnyderApiError(error) && error.httpStatus === 404
  );
});

test('timeout membatalkan request', async () => {
  const slowFetch = ((_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }));
  const api = new SnyderApi({ fetch: slowFetch, timeoutMs: 20 });
  await assert.rejects(api.home('anime'), (error) =>
    isSnyderApiError(error) && error.code === 'REQUEST_TIMEOUT'
  );
});

test('toProxyUrl hanya membungkus URL http/https yang valid', () => {
  const base = 'https://api.test';
  assert.equal(
    toProxyUrl(base, 'https://cdn.test/a.jpg'),
    `https://api.test/proxy?url=${encodeURIComponent('https://cdn.test/a.jpg')}`
  );
  assert.match(toProxyUrl(base, 'http://cdn.test/a.jpg'), /url=https%3A%2F%2Fcdn.test%2Fa.jpg/);
  assert.equal(toProxyUrl(base, 'data:image/png;base64,xx'), 'data:image/png;base64,xx');
  assert.equal(toProxyUrl(base, ''), '');
  assert.equal(toProxyUrl(base, '/proxy?url=x'), '/proxy?url=x');
  assert.equal(
    toProxyUrl(base, 'https://cdn.test/a.jpg', 'https://site.test/'),
    `https://api.test/proxy?url=${encodeURIComponent('https://cdn.test/a.jpg')}&referer=${encodeURIComponent('https://site.test/')}`
  );

  const api = createSnyderApi({ baseUrl: base });
  assert.match(api.proxyUrl('https://cdn.test/b.jpg'), /^https:\/\/api\.test\/proxy\?/);
});

test('getFriendlyErrorMessage memberi pesan Indonesia', () => {
  assert.match(
    getFriendlyErrorMessage(new SnyderApiError('RATE_LIMITED', 'raw')),
    /Terlalu banyak permintaan/
  );
  assert.match(getFriendlyErrorMessage(new TypeError('x')), /Tidak dapat terhubung/);
  assert.equal(getFriendlyErrorMessage(new SnyderApiError('KODE_BARU', 'pesan asli')), 'pesan asli');
});

test('apiKey dikirim sebagai header X-API-Key (dan keyStatus memakai endpoint /api/keys/me)', async () => {
  const { fetch: fetchImpl, calls } = mockFetch((url) => {
    if (url.endsWith('/api/keys/me')) {
      return json({ ok: true, data: { authenticated: true, tier: 'free' }, error: null, meta: {} });
    }
    return json({ ok: true, data: {}, error: null, meta: {} });
  });
  const api = new SnyderApi({ baseUrl: 'https://api.test', apiKey: 'sk_abc123', fetch: fetchImpl });

  assert.equal(calls.length, 0);
  await api.home('anime');
  assert.equal(calls[0].init.headers['X-API-Key'], 'sk_abc123');

  const status = await api.keyStatus();
  assert.equal(calls[1].url, 'https://api.test/api/keys/me');
  assert.equal(status.tier, 'free');

  // Tanpa apiKey: header tidak dikirim.
  const plain = new SnyderApi({ baseUrl: 'https://api.test', fetch: fetchImpl });
  await plain.home('anime');
  assert.equal(calls[2].init.headers['X-API-Key'], undefined);
});

test('server() memuat ulang episode lalu retry sekali saat resolve gagal', async () => {
  let serverCalls = 0;
  const { fetch: fetchImpl, calls } = mockFetch((url) => {
    if (url.includes('/episode')) {
      return json({ ok: true, data: { details: { title: 'Ep 12' } }, error: null, meta: {} });
    }
    serverCalls += 1;
    if (serverCalls === 1) {
      return json(
        { ok: false, data: null, error: { code: 'UPSTREAM_ERROR', message: 'nonce kedaluwarsa' }, meta: {} },
        502
      );
    }
    return json({ ok: true, data: { url: 'https://player.test/e/12' }, error: null, meta: {} });
  });

  const api = new SnyderApi({ baseUrl: 'https://api.test', fetch: fetchImpl });
  const result = await api.server('anime', { id: 'srv-12', episodeId: 'ep-12' });
  assert.equal(result.url, 'https://player.test/e/12');
  assert.equal(serverCalls, 2);
  assert.ok(calls.some((call) => call.url.includes('/episode?id=ep-12')));
});

test('server() tidak retry saat kena rate limit', async () => {
  let calls = 0;
  const { fetch: fetchImpl } = mockFetch(() => {
    calls += 1;
    return json(
      { ok: false, data: null, error: { code: 'RATE_LIMITED', message: 'penuh' }, meta: {} },
      429,
      { 'retry-after': '10' }
    );
  });
  const api = new SnyderApi({ baseUrl: 'https://api.test', fetch: fetchImpl });
  await assert.rejects(api.server('anime', { id: 'srv-1', episodeId: 'ep-1' }), (error) =>
    isSnyderApiError(error) && error.code === 'RATE_LIMITED'
  );
  assert.equal(calls, 1);
});
