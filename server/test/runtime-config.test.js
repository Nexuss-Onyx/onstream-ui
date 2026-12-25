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
process.env.UPSTREAM_RUNTIME_CONFIG_URL = '';
process.env.ONSTREAM_GATEWAY_SECRET = Buffer.from('runtime-test-gateway-secret').toString('base64');
process.env.ONSTREAM_CLIENT_INFORMATION_JSON = '';
process.env.ONSTREAM_AUTHORIZATION_TOKEN = '';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = async (server) => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
};

const routingDocument = () => ({
  configVersion: 1,
  fallbackApi: 'test-route-value',
  media_resolution: {},
  update_config_source: {},
  update_config_v2: {},
});

test('runtime routing document stays redacted and source-shaped BFF requests are bounded', async (t) => {
  const gatewaySecret = 'runtime-test-gateway-secret';
  const seen = [];
  let configRequestCount = 0;
  let responseMode = 'routing-document';
  let mockPort;
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', async () => {
      const url = new URL(req.url, `http://127.0.0.1:${mockPort}`);
      seen.push({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body: raw ? JSON.parse(raw) : null,
      });
      if (url.pathname === '/v2/client-config') {
        configRequestCount++;
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (responseMode === 'oversize') {
          res.writeHead(200, { 'content-type': 'application/json', 'content-length': '65537' });
          return res.end(' ');
        }
        if (responseMode === 'redirect') {
          res.writeHead(302, { location: `http://127.0.0.1:${mockPort}/redirect-target` });
          return res.end();
        }
        res.setHeader('content-type', 'application/json');
        if (responseMode === 'wrong-schema') return res.end(JSON.stringify({ base_url: 'https://wrong.example', gateway_secret: 'must-not-be-used' }));
        return res.end(JSON.stringify(routingDocument()));
      }
      if (url.pathname === '/redirect-target') {
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify(routingDocument()));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/search/v2') {
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify({ data: { items: [{ subjectId: '7123456789', name: 'Dynamic Title', posterImageUrl: 'https://pbcdn.aoneroom.com/poster.jpg' }] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/get') {
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify({ data: { subjectId: '7123456789', name: 'Dynamic Title', synopsis: 'Detail from local mock' } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/play-info') {
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify({ data: { streams: [] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/resource') {
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify({ data: { streams: [{ url: 'https://cdn.example/movie.mp4', quality: '720p' }] } }));
      }
      if (url.pathname === '/wefeed-mobile-bff/subject-api/get-stream-captions') {
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify({ data: { captions: [{ url: 'https://cdn.example/captions.vtt', language: 'en' }] } }));
      }
      res.statusCode = 404;
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ error: gatewaySecret }));
    });
  });
  mockPort = await listen(mock);
  process.env.UPSTREAM_RUNTIME_CONFIG_URL = `http://127.0.0.1:${mockPort}/v2/client-config`;

  const { config } = await import('../src/config.js');
  const { clearRuntimeConfigCache } = await import('../src/providers/runtime-config.js');
  const { loadRuntimeConfig } = await import('../src/providers/runtime-config.js');
  const { NATIVE_RUNTIME_BFF_BASE_URL, selectRuntimeBffBaseUrl } = await import('../src/providers/upstream.js');
  const { createApp } = await import('../src/index.js');
  const server = http.createServer(createApp());
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const get = async (path) => {
    const response = await fetch(`${base}${path}`);
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  t.after(async () => { await close(server); await close(mock); });

  const [bootstrapA, bootstrapB] = await Promise.all([
    get('/api/bootstrap?refresh=1'),
    get('/api/bootstrap?refresh=1'),
  ]);
  for (const bootstrap of [bootstrapA, bootstrapB]) {
    assert.equal(bootstrap.status, 200);
    assert.equal(bootstrap.headers.get('cache-control'), 'no-store');
    assert.equal(bootstrap.body.runtimeConfig.available, true);
    assert.equal(bootstrap.body.runtimeConfig.state, 'routing-document-loaded');
    assert.equal(bootstrap.body.runtimeConfig.selectedBaseHost, '127.0.0.1');
    assert.deepEqual(bootstrap.body.runtimeConfig.documentKeys, [
      'configVersion', 'fallbackApi', 'media_resolution', 'update_config_source', 'update_config_v2',
    ]);
    assert.equal(bootstrap.body.ready, true);
    assert.equal(JSON.stringify(bootstrap.body).includes(gatewaySecret), false);
    assert.equal(JSON.stringify(bootstrap.body).includes('must-not-be-used'), false);
  }
  assert.equal(configRequestCount, 1, 'concurrent bootstrap requests share one config fetch');
  const runtime = await loadRuntimeConfig();
  assert.equal(runtime.configBaseUrl, `http://127.0.0.1:${mockPort}`);
  assert.equal(NATIVE_RUNTIME_BFF_BASE_URL, 'https://api6.aoneroom.com');
  assert.equal(selectRuntimeBffBaseUrl(runtime.configBaseUrl, 'production'), NATIVE_RUNTIME_BFF_BASE_URL);
  assert.equal(selectRuntimeBffBaseUrl(runtime.configBaseUrl, 'test'), runtime.configBaseUrl);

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
  assert.deepEqual(searchCall.query, {}, 'native search helper removes the host selector before dispatch');
  assert.deepEqual(searchCall.body, { keyword: 'Dynamic Title', page: 1, perPage: 10 });
  const clientInfo = JSON.parse(searchCall.headers['x-client-info']);
  assert.deepEqual(Object.keys(clientInfo), [
    'package_name', 'version_name', 'version_code', 'os', 'os_version', 'install_ch',
    'device_id', 'install_store', 'gaid', 'brand', 'model', 'system_language', 'net',
    'region', 'timezone', 'sp_code',
  ]);
  assert.equal(clientInfo.package_name, 'com.community.newroom');
  assert.equal(clientInfo.version_name, 'os.3.0.15.5000.03');
  assert.equal(clientInfo.version_code, 50050003);
  assert.equal(clientInfo.os_version, 'unknown');
  assert.equal(clientInfo.net, 'NETWORK_UNKNOWN');
  assert.match(clientInfo.device_id, /^[0-9a-f-]{36}$/i);
  assert.match(clientInfo.gaid, /^[0-9a-f-]{36}$/i);
  assert.equal(searchCall.headers['user-agent'], 'okhttp/4.12.0');
  assert.equal(searchCall.headers['x-play-mode'], '2');
  assert.equal(searchCall.headers['x-family-mode'], '0');
  assert.equal(searchCall.headers['x-idle-data'], '1');
  assert.equal(searchCall.headers['x-client-status'], '0');
  const [timestamp, version, signature] = searchCall.headers['x-tr-signature'].split('|');
  const expectedSignature = crypto.createHmac('md5', gatewaySecret)
    .update('POST\n/wefeed-mobile-bff/subject-api/search/v2')
    .digest('base64');
  assert.match(timestamp, /^\d+$/);
  assert.equal(version, '2');
  assert.equal(signature, expectedSignature);
  const [tokenTimestamp, tokenDigest] = searchCall.headers['x-client-token'].split(',');
  assert.equal(tokenTimestamp, timestamp);
  assert.equal(tokenDigest, crypto.createHash('md5').update([...timestamp].reverse().join('')).digest('hex'));

  const filteredSearch = await get('/api/catalog/search?provider=authorized-upstream&query=Filtered&page=3&tabId=2&sortBy=release&order=desc&yearMin=1980&yearMax=2025&genres=action&genres=drama&countries=US&countries=GB&hasResourceOnly=true');
  assert.equal(filteredSearch.status, 200);
  const filteredSearchCall = seen.filter((item) => item.path.endsWith('/search/v2')).at(-1);
  assert.deepEqual(filteredSearchCall.query, {});
  assert.deepEqual(filteredSearchCall.body, {
    keyword: 'Filtered',
    page: 3,
    perPage: 10,
    tabId: '2',
    sortBy: 'release',
    order: 'desc',
    filters: {
      yearMin: 1980,
      yearMax: 2025,
      genre: ['action', 'drama'],
      country: ['US', 'GB'],
      hasResourceOnly: true,
    },
  });

  const detail = await get('/api/catalog/detail/7123456789?provider=authorized-upstream&mediaType=movie');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.id, '7123456789');
  assert.equal(detail.body.overview, 'Detail from local mock');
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

  const requestCountBeforeMissingSecret = seen.filter((item) => item.path.includes('/wefeed-mobile-bff/')).length;
  const savedGatewaySecret = config.upstream.gatewaySecretB64;
  config.upstream.gatewaySecretB64 = '';
  const missingSecret = await get('/api/catalog/search?provider=authorized-upstream&query=server-secret-required');
  assert.equal(missingSecret.status, 503);
  assert.match(missingSecret.body.error.message, /not configured/i);
  assert.equal(seen.filter((item) => item.path.includes('/wefeed-mobile-bff/')).length, requestCountBeforeMissingSecret);
  assert.equal(JSON.stringify(missingSecret.body).includes(gatewaySecret), false);
  config.upstream.gatewaySecretB64 = savedGatewaySecret;

  const unsupportedRoutes = [
    ['/api/catalog/discover?provider=authorized-upstream', '/subject-api/list'],
    ['/api/catalog/trending?provider=authorized-upstream', '/trending/v2'],
    ['/api/catalog/recommendations/7123456789?provider=authorized-upstream', '/subject-api/detail-rec'],
  ];
  for (const [route, unsupportedPath] of unsupportedRoutes) {
    const response = await get(route);
    assert.equal(response.status, 503);
    assert.equal(JSON.stringify(response.body).includes(gatewaySecret), false);
    assert.equal(seen.some((item) => item.path.endsWith(unsupportedPath)), false);
  }

  for (const mode of ['wrong-schema', 'oversize', 'redirect']) {
    clearRuntimeConfigCache();
    responseMode = mode;
    const response = await get('/api/bootstrap?refresh=1');
    assert.equal(response.status, 200);
    assert.equal(response.body.runtimeConfig.available, false);
    assert.equal(response.body.ready, false);
    assert.equal(JSON.stringify(response.body).includes(gatewaySecret), false);
  }
  assert.equal(seen.some((item) => item.path === '/redirect-target'), false, 'client-config redirects are not followed');

  clearRuntimeConfigCache();
  responseMode = 'routing-document';
  config.upstream.runtimeConfigEnabled = false;
  for (const path of ['/api/catalog/suggest?keyword=test', '/api/catalog/season-info/7123456789']) {
    const response = await get(path);
    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, 'PROVIDER_NOT_CONFIGURED');
  }
});
