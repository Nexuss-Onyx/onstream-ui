import express from 'express';
import compression from 'compression';
import cors from 'cors';
import morgan from 'morgan';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { errorHandler } from './errors.js';
import routes from './api/routes.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(__dirname, '../../client');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'strong');
  app.use(compression());
  app.use(cors());
  app.use(express.json({ limit: '256kb' }));
  if (config.env !== 'test') app.use(morgan('combined'));
  app.use('/api', routes);
  app.use(express.static(clientDir, { index: 'index.html' }));
  app.get('/', (req, res) => res.json({
    service: 'MoviesPro',
    docs: '/openapi.json',
    health: '/api/health',
    config: '/api/config',
    providers: '/api/providers',
  }));
  app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route ${req.method} ${req.path}` } }));
  app.use(errorHandler);
  return app;
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  const app = createApp();
  app.listen(config.port, config.host, () => {
    console.log(`[MoviesPro] listening on http://${config.host}:${config.port}`);
  });
}
