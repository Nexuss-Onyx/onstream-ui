import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from './config.js';
import { createApp } from './express-app.js';
export { createApp };

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const publicCandidates = [
  path.resolve(process.cwd(), 'public'),
  path.resolve(moduleDir, '../../public'),
];
const publicDir = publicCandidates.find((candidate) => existsSync(path.join(candidate, 'index.html'))) || publicCandidates[0];
// Serve the generated browser bundle only in hosted mode; local server behavior stays unchanged.
const app = process.env.VERCEL
  ? createApp({ serveClient: true, staticDir: publicDir })
  : createApp();
export default app;

const invokedFile = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedFile === import.meta.url) {
  app.listen(config.port, config.host, () => {
    console.log(`[OnStream] listening on http://${config.host}:${config.port}`);
  });
}
