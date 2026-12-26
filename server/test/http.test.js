import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fetchJson, fetchJsonFailover } from '../src/utils/http.js';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = async (server) => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
};

const correlationIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

test('HTTP utility rejects redirects and does not follow an auth failure to another base', async (t) => {
  let redirectedRequests = 0;
  let authRequests = 0;
  let fallbackRequests = 0;
  const redirectTarget = http.createServer((req, res) => {
    redirectedRequests++;
    res.setHeader('content-type', 'application/json');
    res.end('{}');
  });
  const first = http.createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: `http://127.0.0.1:${redirectPort}/target` });
      return res.end();
    }
    authRequests++;
    res.statusCode = 401;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'sensitive-body-must-not-leak' }));
  });
  const fallback = http.createServer((req, res) => {
    fallbackRequests++;
    res.setHeader('content-type', 'application/json');
    res.end('{}');
  });
  const redirectPort = await listen(redirectTarget);
  const firstPort = await listen(first);
  const fallbackPort = await listen(fallback);
  t.after(async () => { await close(redirectTarget); await close(first); await close(fallback); });

  await assert.rejects(
    fetchJson(`http://127.0.0.1:${firstPort}/redirect`, { retries: 3 }),
    (error) => error.code === 'UPSTREAM_ERROR' && error.upstreamStatus === 302
      && !error.correlationId && !error.details?.correlationId,
  );
  assert.equal(redirectedRequests, 0);

  await assert.rejects(
    fetchJsonFailover(
      [`http://127.0.0.1:${firstPort}`, `http://127.0.0.1:${fallbackPort}`],
      () => '/protected',
      { retries: 3 },
    ),
    (error) => error.code === 'UPSTREAM_ERROR' && error.upstreamStatus === 401
      && !error.correlationId && !error.details?.correlationId
      && !JSON.stringify(error).includes('sensitive-body-must-not-leak'),
  );
  assert.equal(authRequests, 1);
  assert.equal(fallbackRequests, 0);
});

test('opt-in upstream 403 diagnostics expose a safe reference and redact request and response data', async (t) => {
  const queryMarker = 'private-query-marker';
  const tokenMarker = 'gateway-token-marker';
  const deviceMarker = 'private-device-identifier-marker';
  const requestBodyMarker = 'private-request-body-marker';
  const responseBodyMarker = 'private-upstream-response-marker';
  let receivedRequest;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      receivedRequest = {
        url: req.url,
        authorization: req.headers.authorization,
        clientInfo: req.headers['x-client-info'],
        body: Buffer.concat(chunks).toString(),
      };
      res.statusCode = 403;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ message: responseBodyMarker, token: `Bearer ${tokenMarker}` }));
    });
  });
  const port = await listen(server);
  t.after(() => close(server));

  const capturedLogs = [];
  const originalConsoleError = console.error;
  console.error = (...args) => capturedLogs.push(args);
  let failure;
  try {
    await assert.rejects(
      fetchJson(`http://127.0.0.1:${port}/search?query=${queryMarker}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${tokenMarker}`,
          'x-client-info': deviceMarker,
        },
        body: JSON.stringify({ query: queryMarker, private: requestBodyMarker }),
        label: 'Authorized Upstream',
        diagnosticsProvider: 'authorized-upstream',
        operation: 'search',
        retries: 0,
      }),
      (error) => {
        failure = error;
        assert.equal(error.code, 'UPSTREAM_ERROR');
        assert.equal(error.upstreamStatus, 403);
        assert.equal(error.details.upstreamStatus, 403);
        assert.match(error.details.correlationId, correlationIdPattern);
        return true;
      },
    );
  } finally {
    console.error = originalConsoleError;
  }

  assert.deepEqual(receivedRequest, {
    url: `/search?query=${queryMarker}`,
    authorization: `Bearer ${tokenMarker}`,
    clientInfo: deviceMarker,
    body: JSON.stringify({ query: queryMarker, private: requestBodyMarker }),
  });
  assert.equal(capturedLogs.length, 1);
  assert.equal(capturedLogs[0][0], '[OnStream] upstream_request_failed');
  const diagnostic = JSON.parse(capturedLogs[0][1]);
  assert.deepEqual(Object.keys(diagnostic).sort(), [
    'attempts', 'correlationId', 'event', 'failureKind', 'method', 'operation',
    'provider', 'upstreamHost', 'upstreamStatus',
  ].sort());
  assert.equal(diagnostic.event, 'upstream_request_failed');
  assert.equal(diagnostic.correlationId, failure.details.correlationId);
  assert.equal(diagnostic.provider, 'authorized-upstream');
  assert.equal(diagnostic.operation, 'search');
  assert.equal(diagnostic.upstreamHost, '127.0.0.1');
  assert.equal(diagnostic.method, 'POST');
  assert.equal(diagnostic.upstreamStatus, 403);
  assert.equal(diagnostic.attempts, 1);
  assert.equal(diagnostic.failureKind, 'http');

  const serializedOutput = JSON.stringify({ capturedLogs, error: failure });
  for (const forbidden of [
    tokenMarker,
    deviceMarker,
    queryMarker,
    requestBodyMarker,
    responseBodyMarker,
  ]) {
    assert.equal(serializedOutput.includes(forbidden), false, `diagnostics leaked ${forbidden}`);
  }
});

test('429 is retried exactly once only when the source-backed option is enabled', async (t) => {
  let enabledCount = 0;
  let disabledCount = 0;
  const server = http.createServer((req, res) => {
    const enabled = req.url === '/enabled';
    const count = enabled ? ++enabledCount : ++disabledCount;
    if (count === 1) {
      res.statusCode = 429;
      res.end('{}');
      return;
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
  });
  const port = await listen(server);
  t.after(() => close(server));

  const enabled = await fetchJson(`http://127.0.0.1:${port}/enabled`, { retries: 0, retry429Once: true });
  assert.deepEqual(enabled, { ok: true });
  assert.equal(enabledCount, 2);

  await assert.rejects(
    fetchJson(`http://127.0.0.1:${port}/disabled`, { retries: 0 }),
    (error) => error.code === 'UPSTREAM_ERROR' && error.upstreamStatus === 429,
  );
  assert.equal(disabledCount, 1);
});

test('generic retries remain bounded by the per-call limit', async (t) => {
  let count = 0;
  const server = http.createServer((req, res) => {
    count++;
    res.statusCode = 503;
    res.end('{}');
  });
  const port = await listen(server);
  t.after(() => close(server));

  await assert.rejects(fetchJson(`http://127.0.0.1:${port}/busy`, { retries: 1 }));
  assert.equal(count, 2);
});
