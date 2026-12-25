import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';

process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.AUTH_SECRET = '';
process.env.TMDB_ENABLED = 'false';
process.env.UPSTREAM_ENABLED = 'false';
process.env.PROXY_ENABLED = 'false';

const close = async (server) => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
};

test('hosted Vercel entrypoint starts without AUTH_SECRET and keeps health available', async (t) => {
  const { default: app } = await import('../../src/index.js');
  assert.equal(typeof app, 'function');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => close(server));
  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');
  const token = await fetch(`http://127.0.0.1:${port}/api/auth/token`, { method: 'POST' });
  assert.equal(token.status, 503);
  assert.equal((await token.json()).error.code, 'AUTH_NOT_CONFIGURED');
  const { config } = await import('../src/config.js');
  const originalSecret = config.authSecret;
  try {
    config.authSecret = 'too-short';
    const shortSecretToken = await fetch(`http://127.0.0.1:${port}/api/auth/token`, { method: 'POST' });
    assert.equal(shortSecretToken.status, 503);
    assert.equal((await shortSecretToken.json()).error.code, 'AUTH_NOT_CONFIGURED');
  } finally {
    config.authSecret = originalSecret;
  }
  const playback = await fetch(`http://127.0.0.1:${port}/api/streams/resolve`);
  assert.equal(playback.status, 503);
  assert.equal((await playback.json()).error.code, 'AUTH_NOT_CONFIGURED');
  const favicon = await fetch(`http://127.0.0.1:${port}/favicon.ico`);
  assert.equal(favicon.status, 204);
});

test('Vercel routes only API paths to Express and loads app-config.js once', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.rewrites, [{ source: '/api/(.*)', destination: { service: 'onstream' } }]);
  assert.equal(manifest.services.onstream.functions['src/index.js'].excludeFiles, 'client/**');
  const html = await readFile(new URL('../../client/index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/src="\.\/app-config\.js"/g) || []).length, 1);
});
