import { chmod, mkdir, rm, copyFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const workspaceRequire = createRequire(resolve(root, 'server/package.json'));
const { build } = workspaceRequire('esbuild');
const source = resolve(root, 'client');
const outputs = [resolve(root, 'dist'), resolve(root, 'public')];
const staticFiles = ['index.html', 'styles.css'];
const backendOrigin = String(process.env.ONSTREAM_BACKEND_ORIGIN || '').trim().replace(/\/$/, '');
const testBuild = process.env.ONSTREAM_TEST_BUILD === '1';
if (backendOrigin) {
  const parsed = new URL(backendOrigin);
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
    throw new Error('ONSTREAM_BACKEND_ORIGIN must use HTTPS outside local development.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('ONSTREAM_BACKEND_ORIGIN must be an origin only, without credentials, path, query, or fragment.');
  }
}
const configScript = `window.__ONSTREAM_CONFIG__ = Object.freeze({ backendOrigin: ${JSON.stringify(backendOrigin)}, testBuild: ${testBuild} });\n`;
const browserPlugins = process.env.ONSTREAM_BROWSER_BUILD === '1'
  ? [{
    name: 'tauri-browser-stubs',
    setup(buildContext) {
      const stubPath = resolve(root, 'scripts/tauri-browser-stubs.js');
      buildContext.onResolve(
        { filter: /^@tauri-apps\/plugin-(deep-link|opener)$/ },
        () => ({ path: stubPath }),
      );
    },
  }]
  : [];

for (const output of outputs) {
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true, mode: 0o755 });
  await chmod(output, 0o755);
  for (const file of staticFiles) {
    const destination = resolve(output, file);
    await copyFile(resolve(source, file), destination);
    await chmod(destination, 0o644);
  }
  const configPath = resolve(output, 'app-config.js');
  await writeFile(configPath, configScript, 'utf8');
  await chmod(configPath, 0o644);
  await build({
    entryPoints: [resolve(source, 'onstream-client.js')],
    outfile: resolve(output, 'onstream-client.js'),
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2020',
    plugins: browserPlugins,
    minify: process.env.NODE_ENV === 'production',
    logLevel: 'warning'
  });
}
console.log(`Bundled the OnStream client and static shell into dist/ and public/.`);
