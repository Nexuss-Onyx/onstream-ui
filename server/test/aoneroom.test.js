import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { issueTestGoogleToken, requestHeaders } from './helpers/onstream-auth.js';

process.env.NODE_ENV = 'test';
process.env.AUTH_SECRET = 'aoneroom-test-auth-secret-with-at-least-thirty-two-characters';
process.env.GOOGLE_CLIENT_ID = 'aoneroom-test.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'aoneroom-test-google-secret';
process.env.GOOGLE_REDIRECT_URI = 'https://onstream-ui.vercel.app/api/auth/google/callback';
process.env.ONSTREAM_GOOGLE_ALLOWED_EMAIL = 'tadi0781@gmail.com';
process.env.TMDB_ENABLED = 'false';
process.env.TMDB_API_KEY = '';
process.env.UPSTREAM_ENABLED = 'true';
process.env.UPSTREAM_RUNTIME_CONFIG_ENABLED = 'false';
process.env.UPSTREAM_ID = 'aoneroom-compatible';
process.env.UPSTREAM_HOST_PARAM = 'host';
process.env.UPSTREAM_HOST_VALUE = 'moviebox.ph';
process.env.UPSTREAM_SIGNING_ALGORITHM = 'hmac-md5';
process.env.UPSTREAM_SIGNING_SECRET = 'authorized-test-runtime-secret';
process.env.UPSTREAM_SIGNING_FORMAT = 'ts|2|hmac';
process.env.UPSTREAM_METHOD_SEARCH = 'POST';
process.env.UPSTREAM_METHOD_DISCOVER = 'POST';
process.env.UPSTREAM_METHOD_TRENDING = 'POST';
process.env.UPSTREAM_METHOD_RECOMMENDATIONS = 'POST';
process.env.UPSTREAM_PATH_CLIENT_CONFIG = '/v2/client-config';
process.env.UPSTREAM_PATH_BOTTOM_TAB = '/wefeed-mobile-bff/subject-api/bottom-tab';
process.env.UPSTREAM_PATH_SEARCH = '/wefeed-mobile-bff/subject-api/search/v2';
process.env.UPSTREAM_PATH_DETAIL = '/wefeed-mobile-bff/subject-api/get';
process.env.UPSTREAM_PATH_PLAY_INFO = '/wefeed-mobile-bff/subject-api/play-info';
process.env.UPSTREAM_PATH_CAPTIONS = '/wefeed-mobile-bff/subject-api/get-stream-captions';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

 test('local provider adapter stays behind Google auth/profile and maps its signed POST requests', async (t) => {
  const seen = [];
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://127.0.0.1');
      seen.push({ method: req.method, path: url.pathname, query: url.searchParams.get('host'), sig: req.headers['x-tr-signature'], body: raw ? JSON.parse(raw) : null });
      res.setHeader('content-type', 'application/json');
      if (url.pathname === '/wefeed-mobile-bff/subject-api/bottom-tab') {
        return res.end(JSON.stringify({ data: { bottomTabs: [{ name: 'Home', btTabCode: 'HOME' }] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/search/v2') {
        return res.end(JSON.stringify({ data: { results: [{ subjectId: '7123456789', title: 'Aoneroom Test Fixture', posterImageUrl: 'https://pbcdn.aoneroom.com/p.jpg' }] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/get') {
        return res.end(JSON.stringify({ data: { subjectId: '7123456789', title: 'Aoneroom Test Fixture', synopsis: 'fixture detail' } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/play-info') {
        return res.end(JSON.stringify({ data: { streams: [{ url: `http://127.0.0.1:${mockPort}/local.m3u8`, type: 'hls', quality: '1080p' }] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/get-stream-captions') {
        return res.end(JSON.stringify({ data: { captions: [{ languageCode: 'en', languageName: 'English', url: `http://127.0.0.1:${mockPort}/cap.vtt` }] } }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  const mockPort = await listen(mock);
  process.env.UPSTREAM_BASE_URLS = `http://127.0.0.1:${mockPort}`;
  const { createApp } = await import('../src/index.js');
  const server = http.createServer(createApp());
  const port = await listen(server);
  const token = await issueTestGoogleToken();
  const headers = requestHeaders({ token });
  const get = async (path) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { headers });
    return { status: response.status, headers: response.headers, json: await response.json() };
  };
  t.after(async () => {
    for (const current of [server, mock]) {
      current.closeAllConnections?.();
      await new Promise((resolve) => current.close(resolve));
    }
  });

  const cfg = await get('/api/config');
  assert.equal(cfg.json.tmdbConfigured, false);
  assert.equal(cfg.json.bootstrapAvailable, true);
  assert.equal(cfg.json.providers[1].enabled, true);

  const boot = await get('/api/bootstrap');
  assert.equal(boot.status, 200);
  assert.equal(boot.json.tabs.bottomTabs[0].btTabCode, 'HOME');
  assert.equal(boot.json.bottomTab.data.bottomTabs[0].name, 'Home');
  assert.equal(boot.json.runtimeConfig.available, false);
  assert.equal(boot.json.ready, true);

  const search = await get('/api/catalog/search?query=test');
  assert.equal(search.status, 200);
  assert.equal(search.json.results[0].id, '7123456789');
  assert.equal(search.json.results[0].title, 'Aoneroom Test Fixture');
  assert.equal(search.json.results[0].poster, 'https://pbcdn.aoneroom.com/p.jpg');

  const detail = await get('/api/catalog/detail/7123456789');
  assert.equal(detail.json.overview, 'fixture detail');

  const streams = await get('/api/streams/resolve?id=7123456789&quality=1080p');
  assert.equal(streams.status, 200);
  assert.equal(streams.json.best.type, 'hls');

  const subs = await get('/api/subtitles?id=7123456789');
  assert.equal(subs.json.tracks[0].language, 'en');

  const searchCall = seen.find((item) => item.path.endsWith('/search/v2'));
  assert.equal(searchCall.method, 'POST');
  assert.equal(searchCall.query, 'moviebox.ph');
  assert.match(searchCall.sig, /^\d+\|2\|[a-f0-9]{32}$/);
  assert.deepEqual(searchCall.body, { query: 'test', page: 1 });
});
