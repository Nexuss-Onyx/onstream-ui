import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.AUTH_SECRET = '';
process.env.TMDB_ENABLED = 'false';
process.env.TMDB_API_KEY = '';
process.env.UPSTREAM_ENABLED = 'false';
process.env.UPSTREAM_BASE_URLS = '';
process.env.UPSTREAM_RUNTIME_CONFIG_ENABLED = 'true';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

test('runtime client-config stays server-side and enables only documented operations', async (t) => {
  const gatewaySecret = 'runtime-test-gateway-secret';
  const authorizationToken = 'runtime-test-bearer-token';
  const clientInformation = 'runtime-test-client-information';
  const seen = [];
  let mockPort;
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const url = new URL(req.url, `http://127.0.0.1:${mockPort}`);
      seen.push({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body: raw ? JSON.parse(raw) : null,
      });
      res.setHeader('content-type', 'application/json');
      if (url.pathname === '/v2/client-config') {
        return res.end(JSON.stringify({ data: {
          base_url: `http://127.0.0.1:${mockPort}`,
          gateway_secret: gatewaySecret,
          client_information: clientInformation,
          user_agent: 'OnStream-Test/1.0',
          authorization_token: authorizationToken,
        } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/search/v2') {
        return res.end(JSON.stringify({ data: { items: [{ subjectId: '7123456789', name: 'Dynamic Title', posterImageUrl: 'https://pbcdn.aoneroom.com/poster.jpg' }] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/get') {
        return res.end(JSON.stringify({ data: { subjectId: '7123456789', name: 'Dynamic Title', synopsis: 'Detail from mock runtime upstream' } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/play-info') {
        return res.end(JSON.stringify({ data: { streams: [] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/resource') {
        return res.end(JSON.stringify({ data: { streams: [{ url: 'https://cdn.example/movie.mp4', quality: '720p' }] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/get-stream-captions') {
        return res.end(JSON.stringify({ data: { captions: [{ url: 'https://cdn.example/captions.vtt', language: 'en' }] } }));
      }
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: gatewaySecret, token: authorizationToken }));
    });
  });
  mockPort = await listen(mock);
  process.env.UPSTREAM_RUNTIME_CONFIG_URL = `http://127.0.0.1:${mockPort}/v2/client-config`;
  const { createApp } = await import('../src/index.js');
  const server = http.createServer(createApp());
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const get = async (path) => {
    const response = await fetch(`${base}${path}`);
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  t.after(async () => {
    for (const item of [server, mock]) {
      item.closeAllConnections?.();
      await new Promise((resolve) => item.close(resolve));
    }
  });

  const bootstrap = await get('/api/bootstrap');
  assert.equal(bootstrap.status, 200);
  assert.equal(bootstrap.headers.get('cache-control'), 'no-store');
  assert.equal(bootstrap.body.runtimeConfig.available, true);
  assert.equal(bootstrap.body.runtimeConfig.hasGatewaySecret, true);
  assert.equal(bootstrap.body.runtimeConfig.hasAuthorizationToken, true);
  assert.equal(JSON.stringify(bootstrap.body).includes(gatewaySecret), false);
  assert.equal(JSON.stringify(bootstrap.body).includes(authorizationToken), false);
  assert.equal(seen.filter((item) => item.path === '/v2/client-config').length, 1);

  const providers = await get('/api/providers');
  const runtimeProvider = providers.body.providers.find((item) => item.id === 'authorized-upstream');
  assert.equal(runtimeProvider.ready, true);
  assert.ok(runtimeProvider.capabilities.includes('search'));
  assert.ok(runtimeProvider.capabilities.includes('detail'));
  assert.equal(runtimeProvider.capabilities.includes('trending'), false);

  const search = await get('/api/catalog/search?provider=authorized-upstream&query=Dynamic%20Title');
  assert.equal(search.status, 200);
  assert.equal(search.body.results[0].id, '7123456789');
  assert.equal(search.body.results[0].title, 'Dynamic Title');
  assert.equal(search.body.results[0].externalIds.tmdb, null);
  const searchCall = seen.find((item) => item.path.endsWith('/search/v2'));
  assert.equal(searchCall.method, 'POST');
  assert.equal(searchCall.query.host, 'moviebox.ph');
  assert.deepEqual(searchCall.body, { keyword: 'Dynamic Title', page: 1, perPage: 10 });
  assert.equal(searchCall.headers.authorization, `Bearer ${authorizationToken}`);
  assert.equal(searchCall.headers['x-client-info'], clientInformation);
  assert.equal(searchCall.headers['user-agent'], 'OnStream-Test/1.0');
  const [, version, signature] = searchCall.headers['x-tr-signature'].split('|');
  const expectedSignature = crypto.createHmac('md5', gatewaySecret)
    .update('POST\n/wefeed-mobile-bff/subject-api/search/v2')
    .digest('hex');
  assert.equal(version, '2');
  assert.equal(signature, expectedSignature);

  const detail = await get('/api/catalog/detail/7123456789?provider=authorized-upstream&mediaType=movie');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.id, '7123456789');
  assert.equal(detail.body.overview, 'Detail from mock runtime upstream');
  const detailCall = seen.find((item) => item.path.endsWith('/subject-api/get'));
  assert.deepEqual(detailCall.query, { host: 'moviebox.ph', subjectId: '7123456789', se: '0' });

  const playback = await get('/api/streams/resolve?id=7123456789&provider=authorized-upstream&quality=720p');
  assert.equal(playback.status, 200);
  assert.equal(playback.body.best.url, 'https://cdn.example/movie.mp4');
  assert.equal(playback.body.best.type, 'mp4');
  const playInfoCall = seen.find((item) => item.path.endsWith('/subject-api/play-info'));
  assert.deepEqual(playInfoCall.query, { host: 'moviebox.ph', subjectId: '7123456789' });
  const resourceCall = seen.find((item) => item.path.endsWith('/subject-api/resource'));
  assert.deepEqual(resourceCall.query, {
    host: 'moviebox.ph', subjectId: '7123456789', page: '1', perPage: '10', all: '0', resolution: '720p',
  });

  const subtitles = await get('/api/subtitles?id=7123456789&streamId=stream-1');
  assert.equal(subtitles.status, 200);
  assert.equal(subtitles.body.tracks[0].url, 'https://cdn.example/captions.vtt');
  const captionsCall = seen.find((item) => item.path.endsWith('/subject-api/get-stream-captions'));
  assert.deepEqual(captionsCall.query, { host: 'moviebox.ph', subjectId: '7123456789', streamId: 'stream-1' });

  const unsupportedRoutes = [
    ['/api/catalog/discover?provider=authorized-upstream', '/subject-api/list'],
    ['/api/catalog/trending?provider=authorized-upstream', '/trending/v2'],
    ['/api/catalog/recommendations/7123456789?provider=authorized-upstream', '/subject-api/detail-rec'],
  ];
  for (const [route, unsupportedPath] of unsupportedRoutes) {
    const response = await get(route);
    assert.equal(response.status, 503);
    assert.equal(JSON.stringify(response.body).includes(gatewaySecret), false);
    assert.equal(JSON.stringify(response.body).includes(authorizationToken), false);
    assert.equal(seen.some((item) => item.path.endsWith(unsupportedPath)), false);
  }
});
