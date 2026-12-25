import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.AUTH_SECRET = '';
process.env.TMDB_ENABLED = 'false';
process.env.UPSTREAM_ENABLED = 'false';

const close = async (server) => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
};

test('root Vercel entrypoint exports an Express app that serves API routes', async (t) => {
  const { default: app } = await import('../../src/index.js');
  assert.equal(typeof app, 'function');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => close(server));
  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');
  const favicon = await fetch(`http://127.0.0.1:${port}/favicon.ico`);
  assert.equal(favicon.status, 204);
});
