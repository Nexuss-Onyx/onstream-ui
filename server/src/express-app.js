import express from 'express';
import compression from 'compression';
import cors from 'cors';
import morgan from 'morgan';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { errorHandler } from './errors.js';
import { createRateLimiter } from './utils/rate-limit.js';
import routes from './api/routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(__dirname, '../../client');
const hosted = Boolean(process.env.VERCEL) || config.env === 'production';

function validateHostedConfig() {
  if (!hosted) return;
  const problems = [];
  if (config.proxyEnabled) problems.push('PROXY_ENABLED must be false for the hosted deployment');
  if (problems.length) throw new Error(`Invalid OnStream hosted configuration: ${problems.join('; ')}`);
}

export function createApp({ serveClient = !process.env.VERCEL, staticDir = clientDir } = {}) {
  validateHostedConfig();
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'strong');
  if (process.env.VERCEL) app.set('trust proxy', 1);
  app.use(compression());
  if (!hosted) app.use(cors());
  else if (config.allowedOrigins.length) app.use(cors({ origin: config.allowedOrigins }));
  app.use(express.json({ limit: '256kb' }));
  if (config.env !== 'test') {
    app.use(morgan('combined', {
      skip: (req) => String(req.originalUrl || '').startsWith('/api/auth/google/'),
    }));
  }
  app.use('/api', createRateLimiter({ limit: 120, windowMs: 60_000 }), routes);
  if (serveClient) app.use(express.static(staticDir, { index: 'index.html' }));
  app.get('/favicon.ico', (req, res) => res.status(204).end());
  app.get('/', (req, res) => res.json({
    service: 'OnStream API',
    health: '/api/health',
    bootstrap: '/api/bootstrap',
  }));
  app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route ${req.method} ${req.path}` } }));
  app.use(errorHandler);
  return app;
}
