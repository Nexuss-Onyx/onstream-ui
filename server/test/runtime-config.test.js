import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { clientProfileHeader, issueTestGoogleToken, requestHeaders } from './helpers/onstream-auth.js';

process.env.NODE_ENV = 'test';
process.env.AUTH_SECRET = 'runtime-test-auth-secret-with-at-least-thirty-two-characters';
process.env.GOOGLE_CLIENT_ID = 'runtime-test.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'runtime-test-google-secret';
process.env.GOOGLE_REDIRECT_URI = 'https://onstream-ui.vercel.app/api/auth/google/callback';
process.env.ONSTREAM_GOOGLE_ALLOWED_EMAIL = 'tadi0781@gmail.com';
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

function profileHeader(overrides = {}) {
  return { 'x-onstream-client-profile': clientProfileHeader(overrides) };
}

test('runtime routing, signed API and temporary test-marker access validate their boundaries', async (t) => {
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
        return res.end(JSON.stringify({ data: { subjectId: '7123456789', name: 'Dynamic Title', synopsis: 'Detail from local test fixture' } }));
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
  const { clearRuntimeConfigCache, loadRuntimeConfig } = await import('../src/providers/runtime-config.js');
  const { NATIVE_RUNTIME_BFF_BASE_URL, selectRuntimeBffBaseUrl } = await import('../src/providers/upstream.js');
  const { createApp } = await import('../src/index.js');
  const server = http.createServer(createApp());
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const token = await issueTestGoogleToken();
  const headers = requestHeaders({ token });
  const get = async (path, requestHeadersOverride = headers) => {
    const response = await fetch(`${base}${path}`, { headers: requestHeadersOverride });
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  const post = async (path, body, requestHeadersOverride = {}) => {
    const response = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...requestHeadersOverride },
      body: JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  t.after(async () => { await close(server); await close(mock); });

  const [bootstrapA, bootstrapB] = await Promise.all([
    get('/api/bootstrap?refresh=1', {}),
    get('/api/bootstrap?refresh=1', {}),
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
    assert.equal(bootstrap.body.auth.googleConfigured, true);
    assert.equal(JSON.stringify(bootstrap.body).includes(gatewaySecret), false);
    assert.equal(JSON.stringify(bootstrap.body).includes('must-not-be-used'), false);
  }
  assert.equal(configRequestCount, 1, 'concurrent bootstrap requests share one config fetch');
  const savedGoogleClientId = config.googleOAuth.clientId;
  try {
    config.googleOAuth.clientId = '';
    const testModeBootstrap = await get('/api/bootstrap?onstream_test_mode=1', {});
    assert.equal(testModeBootstrap.status, 200);
    assert.equal(testModeBootstrap.body.auth.googleConfigured, false);
    assert.equal(testModeBootstrap.body.ready, true, 'test build can start without Google OAuth configured');
    const normalBootstrapWithoutGoogle = await get('/api/bootstrap', {});
    assert.equal(normalBootstrapWithoutGoogle.body.ready, false, 'normal builds still require Google OAuth readiness');
  } finally {
    config.googleOAuth.clientId = savedGoogleClientId;
  }
  const runtime = await loadRuntimeConfig();
  assert.equal(runtime.configBaseUrl, `http://127.0.0.1:${mockPort}`);
  assert.equal(NATIVE_RUNTIME_BFF_BASE_URL, 'https://api6.aoneroom.com');
  assert.equal(selectRuntimeBffBaseUrl(runtime.configBaseUrl, 'production'), NATIVE_RUNTIME_BFF_BASE_URL);
  assert.equal(selectRuntimeBffBaseUrl(runtime.configBaseUrl, 'test'), runtime.configBaseUrl);

  const providers = await get('/api/providers', {});
  const runtimeProvider = providers.body.providers.find((item) => item.id === 'authorized-upstream');
  assert.equal(runtimeProvider.ready, true);
  assert.ok(runtimeProvider.capabilities.includes('search'));
  assert.ok(runtimeProvider.capabilities.includes('detail'));
  assert.equal(runtimeProvider.capabilities.includes('trending'), false);

  const authStartBody = { codeVerifier: 'V'.repeat(43), handoffChallenge: 'C'.repeat(43) };
  const authStartMissingProfile = await post('/api/auth/google/start', authStartBody);
  assert.equal(authStartMissingProfile.status, 400);
  const authStart = await post('/api/auth/google/start', authStartBody, profileHeader());
  assert.equal(authStart.status, 200);
  assert.equal(new URL(authStart.body.authorizationUrl).searchParams.get('client_id'), process.env.GOOGLE_CLIENT_ID);
  const anonymous = await get('/api/catalog/search?provider=authorized-upstream&query=anonymous', profileHeader());
  assert.equal(anonymous.status, 401);
  assert.match(anonymous.body.error.message, /token/i);
  const testModeMissingProfile = await get('/api/catalog/search?provider=authorized-upstream&query=missing-profile&onstream_test_mode=1', {});
  assert.equal(testModeMissingProfile.status, 400, 'test mode still requires a validated Android profile');
  const testModeSearch = await get('/api/catalog/search?provider=authorized-upstream&query=Dynamic%20Title&onstream_test_mode=1', profileHeader());
  assert.equal(testModeSearch.status, 200, 'marked test build can search without a bearer token');
  assert.equal(testModeSearch.body.results[0].title, 'Dynamic Title');
  const testModeBrowsePaths = [
    '/api/catalog/trending?provider=authorized-upstream&onstream_test_mode=1',
    '/api/catalog/discover?provider=authorized-upstream&onstream_test_mode=1',
    '/api/catalog/recommendations/7123456789?provider=authorized-upstream&onstream_test_mode=1',
    '/api/catalog/suggest?keyword=test&onstream_test_mode=1',
    '/api/catalog/season-info/7123456789?onstream_test_mode=1',
    '/api/catalog/genres?provider=tmdb&onstream_test_mode=1',
  ];
  for (const path of testModeBrowsePaths) {
    const response = await get(path, profileHeader());
    assert.notEqual(response.status, 401, `${path} passes the temporary test-mode auth gate`);
  }
  const testModeWithInvalidToken = await get('/api/catalog/search?provider=authorized-upstream&query=invalid-token&onstream_test_mode=1', {
    authorization: 'Bearer invalid-token', ...profileHeader(),
  });
  assert.equal(testModeWithInvalidToken.status, 401, 'an invalid supplied token does not activate the bypass');
  const anonymousDetail = await get('/api/catalog/detail/7123456789?provider=authorized-upstream&onstream_test_mode=0', profileHeader());
  assert.equal(anonymousDetail.status, 401, 'unmarked detail requests remain authenticated');
  const testModeDownloads = await get('/api/downloads?onstream_test_mode=1', profileHeader());
  assert.equal(testModeDownloads.status, 401, 'download management remains authenticated');
  const testModeAuthVerify = await get('/api/auth/verify?onstream_test_mode=1', profileHeader());
  assert.equal(testModeAuthVerify.status, 401, 'session/security routes remain authenticated');
  const exchangeMissingProfile = await post('/api/auth/google/exchange', { handoff: 'x', handoffVerifier: 'V'.repeat(43) });
  assert.equal(exchangeMissingProfile.status, 400);
  const removedTokenEndpoint = await post('/api/auth/token', {});
  assert.equal(removedTokenEndpoint.status, 404);
  const wrongAccountToken = await issueTestGoogleToken({ email: 'other@example.com' });
  const wrongAccount = await get('/api/catalog/search?provider=authorized-upstream&query=wrong-account', requestHeaders({ token: wrongAccountToken }));
  assert.equal(wrongAccount.status, 403);
  const missingProfile = await get('/api/catalog/search?provider=authorized-upstream&query=missing-profile', { authorization: `Bearer ${token}` });
  assert.equal(missingProfile.status, 400);
  assert.equal(missingProfile.body.error.code, 'BAD_REQUEST');
  const invalidProfile = await get('/api/catalog/search?provider=authorized-upstream&query=invalid-profile', requestHeaders({ token, profile: { android_sdk: 23 } }));
  assert.equal(invalidProfile.status, 400);

  const searchPath = '/api/catalog/search?provider=authorized-upstream&query=Dynamic%20Title';
  const search = await get(searchPath);
  assert.equal(search.status, 200);
  assert.equal(search.headers.get('cache-control').includes('no-store'), true);
  assert.equal(search.body.results[0].id, '7123456789');
  assert.equal(search.body.results[0].title, 'Dynamic Title');
  assert.equal(search.body.results[0].externalIds.tmdb, null);
  const searchAgain = await get(searchPath);
  assert.equal(searchAgain.status, 200);
  assert.equal(seen.filter((item) => item.path.endsWith('/search/v2')).length, 1, 'same profile and query use the scoped server cache');
  const otherProfile = requestHeaders({ token, profile: { device_id: 'B'.repeat(32) } });
  const profileIsolated = await get(searchPath, otherProfile);
  assert.equal(profileIsolated.status, 200);
  const sameQueryCalls = seen.filter((item) => item.path.endsWith('/search/v2'));
  assert.equal(sameQueryCalls.length, 2, 'a second Android profile gets an isolated cache entry');
  const searchCall = sameQueryCalls[0];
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
  assert.equal(clientInfo.os_version, '7.1.2');
  assert.equal(clientInfo.net, 'NETWORK_UNKNOWN');
  assert.equal(clientInfo.device_id, 'A'.repeat(32));
  assert.equal(clientInfo.gaid, '');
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
  assert.equal(detail.body.overview, 'Detail from local test fixture');
  const testModeDetail = await get('/api/catalog/detail/7123456789?provider=authorized-upstream&mediaType=movie&onstream_test_mode=1', profileHeader());
  assert.equal(testModeDetail.status, 200, 'marked test build can load details without a bearer token');
  const detailCall = seen.find((item) => item.path.endsWith('/subject-api/get'));
  assert.deepEqual(detailCall.query, { host: 'moviebox.ph', subjectId: '7123456789', se: '0' });

  const playback = await get('/api/streams/resolve?id=7123456789&provider=authorized-upstream&quality=720p');
  assert.equal(playback.status, 200);
  assert.equal(playback.body.best.url, 'https://cdn.example/movie.mp4');
  assert.equal(playback.body.best.type, 'mp4');
  const testModePlayback = await get('/api/streams/resolve?id=7123456789&provider=authorized-upstream&quality=720p&onstream_test_mode=1', profileHeader());
  assert.equal(testModePlayback.status, 200, 'marked test build can resolve playback without a bearer token');
  const playInfoCall = seen.find((item) => item.path.endsWith('/subject-api/play-info'));
  assert.deepEqual(playInfoCall.query, { host: 'moviebox.ph', subjectId: '7123456789' });
  const resourceCall = seen.find((item) => item.path.endsWith('/subject-api/resource'));
  assert.deepEqual(resourceCall.query, {
    host: 'moviebox.ph', subjectId: '7123456789', page: '1', perPage: '10', all: '0', resolution: '720p',
  });

  const subtitles = await get('/api/subtitles?id=7123456789&streamId=stream-1');
  assert.equal(subtitles.status, 200);
  assert.equal(subtitles.body.tracks[0].url, 'https://cdn.example/captions.vtt');
  const testModeSubtitles = await get('/api/subtitles?id=7123456789&streamId=stream-1&onstream_test_mode=1', profileHeader());
  assert.equal(testModeSubtitles.status, 200, 'marked test build can load playback subtitles without a bearer token');
  const testModeProxy = await get('/api/media/proxy?onstream_test_mode=1', profileHeader());
  assert.equal(testModeProxy.status, 400, 'test marker passes auth but proxy configuration checks still run');
  const captionsCall = seen.find((item) => item.path.endsWith('/subject-api/get-stream-captions'));
  assert.deepEqual(captionsCall.query, { host: 'moviebox.ph', subjectId: '7123456789', streamId: 'stream-1' });

  const verifyWithoutProfile = await get('/api/auth/verify', { authorization: `Bearer ${token}` });
  assert.equal(verifyWithoutProfile.status, 400);
  const verify = await get('/api/auth/verify', requestHeaders({ token }));
  assert.equal(verify.status, 200);
  assert.equal(verify.headers.get('cache-control').includes('no-store'), true);
  assert.equal(verify.body.claims.email, 'tadi0781@gmail.com');

  const requestCountBeforeMissingSecret = seen.filter((item) => item.path.includes('/wefeed-mobile-bff/')).length;
  const savedGatewaySecret = config.upstream.gatewaySecretB64;
  config.upstream.gatewaySecretB64 = '';
  const missingSecretResponse = await get('/api/catalog/search?provider=authorized-upstream&query=server-secret-required');
  assert.equal(missingSecretResponse.status, 503);
  assert.match(missingSecretResponse.body.error.message, /not configured/i);
  assert.equal(seen.filter((item) => item.path.includes('/wefeed-mobile-bff/')).length, requestCountBeforeMissingSecret);
  assert.equal(JSON.stringify(missingSecretResponse.body).includes(gatewaySecret), false);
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
    const response = await get('/api/bootstrap?refresh=1', {});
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
