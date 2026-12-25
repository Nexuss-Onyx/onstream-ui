import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { createApp } from './express-app.js';
export { createApp };
const app = createApp();
export default app;

const invokedFile = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedFile === import.meta.url) {
  app.listen(config.port, config.host, () => {
    console.log(`[OnStream] listening on http://${config.host}:${config.port}`);
  });
}
