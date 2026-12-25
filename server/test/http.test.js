import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fetchJson, fetchJsonFailover } from '../src/utils/http.js';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = async (server) => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
};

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
    (error) => error.code === 'UPSTREAM_ERROR' && error.upstreamStatus === 302,
  );
  assert.equal(redirectedRequests, 0);

  await assert.rejects(
    fetchJsonFailover(
      [`http://127.0.0.1:${firstPort}`, `http://127.0.0.1:${fallbackPort}`],
      () => '/protected',
      { retries: 3 },
    ),
    (error) => error.code === 'UPSTREAM_ERROR' && error.upstreamStatus === 401
      && !JSON.stringify(error).includes('sensitive-body-must-not-leak'),
  );
  assert.equal(authRequests, 1);
  assert.equal(fallbackRequests, 0);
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
