import { fileURLToPath } from 'node:url';
import { createApp } from '../server/src/express-app.js';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const app = createApp({ serveClient: true, staticDir: publicDir });

export default app;
