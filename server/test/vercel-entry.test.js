import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';

process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.AUTH_SECRET = '';
process.env.GOOGLE_CLIENT_ID = 'vercel-test.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'vercel-test-google-secret';
process.env.GOOGLE_REDIRECT_URI = 'https://onstream-ui.vercel.app/api/auth/google/callback';
process.env.ONSTREAM_GOOGLE_ALLOWED_EMAIL = 'tadi0781@gmail.com';
process.env.TMDB_ENABLED = 'false';
process.env.UPSTREAM_ENABLED = 'false';
process.env.PROXY_ENABLED = 'false';

const close = async (server) => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
};

test('hosted Vercel backend serves the browser app and requires a valid auth secret for protected routes', async (t) => {
  const { default: app } = await import('../src/index.js');
  assert.equal(typeof app, 'function');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => close(server));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;

  const health = await fetch(`${origin}/api/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'ok');

  const home = await fetch(`${origin}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') || '', /text\/html/);
  const html = await home.text();
  assert.match(html, /app-config\.js/);
  assert.match(html, /onstream-client\.js/);
  assert.equal((html.match(/src="\.\/app-config\.js"/g) || []).length, 1);

  for (const asset of ['/onstream-client.js', '/app-config.js', '/styles.css']) {
    const response = await fetch(`${origin}${asset}`);
    assert.equal(response.status, 200, `${asset} should be served from the generated public directory`);
    assert.ok((await response.text()).length > 0, `${asset} should not be empty`);
  }

  const { config } = await import('../src/config.js');
  const originalSecret = config.authSecret;
  try {
    const verifyWithoutSecret = await fetch(`${origin}/api/auth/verify`);
    assert.equal(verifyWithoutSecret.status, 503);
    assert.equal((await verifyWithoutSecret.json()).error.code, 'AUTH_NOT_CONFIGURED');

    config.authSecret = 'too-short';
    const verifyWithShortSecret = await fetch(`${origin}/api/auth/verify`);
    assert.equal(verifyWithShortSecret.status, 503);
    assert.equal((await verifyWithShortSecret.json()).error.code, 'AUTH_NOT_CONFIGURED');
  } finally {
    config.authSecret = originalSecret;
  }

  const playback = await fetch(`${origin}/api/streams/resolve`);
  assert.equal(playback.status, 503);
  assert.equal((await playback.json()).error.code, 'AUTH_NOT_CONFIGURED');
  const favicon = await fetch(`${origin}/favicon.ico`);
  assert.equal(favicon.status, 204);
});

test('Vercel routes browser and API paths to the backend and avoids the browser app.js entrypoint collision', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.rewrites, [{ source: '/(.*)', destination: { service: 'onstream' } }]);
  assert.equal(manifest.services.onstream.root, '.');
  assert.equal(manifest.services.onstream.entrypoint, 'server/src/index.js');
  const functionConfig = manifest.services.onstream.functions['server/src/index.js'];
  assert.equal(functionConfig.includeFiles, 'public/**');
  assert.equal(functionConfig.excludeFiles, 'client/**');

  for (const file of ['index.html', 'onstream-client.js', 'app-config.js', 'styles.css']) {
    const content = await readFile(new URL(`../../public/${file}`, import.meta.url));
    assert.ok(content.length > 0, `public/${file} should be generated for the function bundle`);
  }
  await assert.rejects(readFile(new URL('../../public/app.js', import.meta.url)), { code: 'ENOENT' });

  const sourceHtml = await readFile(new URL('../../client/index.html', import.meta.url), 'utf8');
  assert.equal((sourceHtml.match(/src="\.\/app-config\.js"/g) || []).length, 1);
  assert.equal((sourceHtml.match(/src="\.\/onstream-client\.js"/g) || []).length, 1);
  const backendEntrypoint = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(backendEntrypoint, /client\/(?:app|onstream-client)\.js/);
});
