import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { issueTestGoogleToken, requestHeaders } from './helpers/onstream-auth.js';

process.env.NODE_ENV = 'test';
process.env.AUTH_SECRET = 'smoke-test-auth-secret-with-at-least-thirty-two-characters';
process.env.GOOGLE_CLIENT_ID = 'smoke-test.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'smoke-test-google-secret';
process.env.GOOGLE_REDIRECT_URI = 'https://onstream-ui.vercel.app/api/auth/google/callback';
process.env.ONSTREAM_GOOGLE_ALLOWED_EMAIL = 'tadi0781@gmail.com';
process.env.TMDB_ENABLED = 'true';
process.env.TMDB_API_KEY = 'test-tmdb-key';
process.env.UPSTREAM_ENABLED = 'true';
process.env.UPSTREAM_BASE_URLS = '';
process.env.PROXY_ENABLED = 'true';

const listen = (server, port = 0) => new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server.address().port)));

test('end-to-end backend wiring uses allowlisted access tokens and validated Android profiles', async (t) => {
  let signatureSeen = '';
  const mock = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('content-type', 'application/json');
    signatureSeen = req.headers['x-tr-signature'] || '';
    if (url.pathname.startsWith('/3/')) {
      if (url.pathname.includes('/search/multi')) {
        return res.end(JSON.stringify({ page: 1, total_pages: 1, total_results: 1, results: [{ id: 42, media_type: 'movie', title: 'Fixture Movie', poster_path: '/p.jpg', vote_average: 8.1 }] }));
      }
      if (url.pathname.includes('/trending/')) {
        return res.end(JSON.stringify({ page: 1, total_pages: 1, total_results: 1, results: [{ id: 7, media_type: 'movie', title: 'Fixture Trending Movie' }] }));
      }
      if (url.pathname.includes('/discover/')) {
        return res.end(JSON.stringify({ page: 1, total_pages: 1, total_results: 1, results: [{ id: 9, media_type: 'movie', title: 'Fixture Discovery' }] }));
      }
      if (url.pathname.includes('/recommendations')) {
        return res.end(JSON.stringify({ page: 1, total_pages: 1, total_results: 1, results: [{ id: 11, media_type: 'movie', title: 'Fixture Recommendation' }] }));
      }
      if (url.pathname.includes('/genre/')) return res.end(JSON.stringify({ genres: [{ id: 28, name: 'Action' }] }));
      return res.end(JSON.stringify({ id: 42, title: 'Fixture Movie', overview: 'fixture detail', runtime: 120, videos: { results: [] } }));
    }
    if (url.pathname === '/play-info') {
      return res.end(JSON.stringify({ data: { streams: [
        { url: `http://127.0.0.1:${mockPort}/media/master.m3u8`, type: 'hls', quality: '720p' },
        { url: `http://127.0.0.1:${mockPort}/media/master.m3u8`, type: 'hls', quality: '1080p', subtitles: [{ url: `http://127.0.0.1:${mockPort}/caption.vtt`, lang: 'en', label: 'English' }] },
      ], captions: [{ url: `http://127.0.0.1:${mockPort}/caption.vtt`, languageCode: 'en', languageName: 'English' }] } }));
    }
    if (url.pathname === '/captions') {
      return res.end(JSON.stringify({ data: { captions: [{ url: `http://127.0.0.1:${mockPort}/caption.srt`, languageCode: 'es', languageName: 'Spanish' }] } }));
    }
    if (url.pathname === '/caption.srt') {
      res.setHeader('content-type', 'text/plain');
      return res.end('1\n00:00:01,000 --> 00:00:02,000\nHola\n');
    }
    if (url.pathname === '/media/master.m3u8') {
      const body = '#EXTM3U\n#EXT-X-VERSION:3\n';
      const range = req.headers.range;
      if (range) {
        const match = range.match(/bytes=(\d+)-(\d*)/);
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), body.length - 1) : body.length - 1;
        const slice = body.slice(start, end + 1);
        res.statusCode = 206;
        res.setHeader('content-range', `bytes ${start}-${end}/${body.length}`);
        res.setHeader('content-length', String(slice.length));
        return res.end(slice);
      }
      res.setHeader('content-length', String(body.length));
      res.setHeader('accept-ranges', 'bytes');
      return res.end(body);
    }
    res.statusCode = 404;
    res.end('{}');
  });
  const mockPort = await listen(mock);
  process.env.UPSTREAM_BASE_URLS = `http://127.0.0.1:${mockPort}`;
  process.env.TMDB_BASE_URL = `http://127.0.0.1:${mockPort}/3`;
  process.env.UPSTREAM_PATH_PLAY_INFO = '/play-info';
  process.env.UPSTREAM_PATH_CAPTIONS = '/captions';
  process.env.UPSTREAM_SIGNING_ALGORITHM = 'hmac-sha256';
  process.env.UPSTREAM_SIGNING_SECRET = 'authorized-test-secret';
  process.env.PROXY_ALLOWED_HOSTS = '127.0.0.1';
  process.env.DOWNLOAD_ALLOWED_HOSTS = '127.0.0.1';

  const { createApp } = await import('../src/index.js');
  const server = http.createServer(createApp());
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const token = await issueTestGoogleToken();
  const headers = requestHeaders({ token });
  const get = async (path, requestHeaders = headers) => {
    const response = await fetch(`${base}${path}`, { headers: requestHeaders });
    return { status: response.status, json: await response.json().catch(() => null), headers: response.headers };
  };
  t.after(async () => {
    for (const current of [server, mock]) {
      current.closeAllConnections?.();
      await new Promise((resolve) => current.close(resolve));
    }
  });

  assert.equal((await get('/api/health', {})).status, 200);
  const cfg = await get('/api/config', {});
  assert.equal(cfg.json.providers[0].enabled, true);
  assert.equal(cfg.json.providers[1].enabled, true);

  const anonymous = await get('/api/catalog/search?query=smoke', { 'x-onstream-client-profile': headers['x-onstream-client-profile'] });
  assert.equal(anonymous.status, 401);
  const search = await get('/api/catalog/search?query=smoke');
  assert.equal(search.status, 200);
  assert.equal(search.json.results[0].title, 'Fixture Movie');
  assert.ok(search.json.results[0].poster.endsWith('/w500/p.jpg'));

  const trending = await get('/api/catalog/trending');
  assert.equal(trending.json.results[0].title, 'Fixture Trending Movie');
  const discover = await get('/api/catalog/discover');
  assert.equal(discover.json.results[0].title, 'Fixture Discovery');
  const detail = await get('/api/catalog/detail/42');
  assert.equal(detail.json.id, '42');
  const recs = await get('/api/catalog/recommendations/42');
  assert.equal(recs.json.results[0].title, 'Fixture Recommendation');
  assert.equal((await get('/api/catalog/genres')).json.genres[0].name, 'Action');

  const verifiedToken = await get('/api/auth/verify', headers);
  assert.equal(verifiedToken.status, 200);
  assert.equal(verifiedToken.json.claims.email, 'tadi0781@gmail.com');
  assert.equal(verifiedToken.headers.get('cache-control').includes('no-store'), true);
  assert.equal((await get('/api/auth/verify', {})).status, 401);
  const removedTokenEndpoint = await fetch(`${base}/api/auth/token`, { method: 'POST' });
  assert.equal(removedTokenEndpoint.status, 404);

  const streams = await get('/api/streams/resolve?id=42&quality=1080p');
  assert.equal(streams.status, 200);
  assert.equal(streams.json.best.quality, '1080p');
  assert.equal(streams.json.streams.length, 2);
  assert.ok(signatureSeen.includes('|2|'));
  assert.ok(streams.json.best.proxyUrl.includes('/api/media/proxy?url='));

  const subs = await get('/api/subtitles?id=42');
  assert.equal(subs.json.tracks[0].language, 'es');

  const converted = await fetch(`${base}/api/subtitles/convert`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: `http://127.0.0.1:${mockPort}/caption.srt` }),
  });
  assert.equal(converted.status, 200);
  assert.ok((await converted.text()).startsWith('WEBVTT'));

  const proxy = await fetch(`${base}${streams.json.best.proxyUrl}`, {
    headers: { ...headers, range: 'bytes=0-10' },
  });
  assert.equal(proxy.status, 206);
  assert.equal(proxy.headers.get('content-range'), 'bytes 0-10/25');
  assert.equal(proxy.headers.get('cache-control').includes('no-store'), true);

  const downloadToken = await issueTestGoogleToken({
    scopes: ['catalog:read', 'playback:resolve', 'playback:read', 'media:proxy', 'downloads:manage'],
  });
  const missingDownloadProfile = await fetch(`${base}/api/downloads`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${downloadToken}` },
    body: JSON.stringify({ url: `http://127.0.0.1:${mockPort}/media/master.m3u8`, filename: 'master.m3u8' }),
  });
  assert.equal(missingDownloadProfile.status, 400);
  const downloadHeaders = requestHeaders({ token: downloadToken });
  const job = await (await fetch(`${base}/api/downloads`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...downloadHeaders },
    body: JSON.stringify({ url: `http://127.0.0.1:${mockPort}/media/master.m3u8`, filename: 'master.m3u8' }),
  })).json();
  assert.equal(job.status, 'ready');
  const file = await fetch(`${base}${job.downloadUrl}`, { headers: downloadHeaders });
  assert.ok((await file.text()).includes('#EXTM3U'));
});
