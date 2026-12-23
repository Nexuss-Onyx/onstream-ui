import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const bool = (v, d = false) =>
  v == null || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
const int = (v, d) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};
const list = (v) =>
  String(v || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export const config = {
  port: int(process.env.PORT, 8787),
  host: process.env.HOST || '0.0.0.0',
  env: process.env.NODE_ENV || 'development',
  authSecret: process.env.AUTH_SECRET || '',
  cacheTtlSeconds: int(process.env.CACHE_TTL_SECONDS, 300),
  cacheMaxEntries: int(process.env.CACHE_MAX_ENTRIES, 2000),
  requestTimeoutMs: int(process.env.REQUEST_TIMEOUT_MS, 20000),
  maxRetries: int(process.env.MAX_RETRIES, 2),
  proxyEnabled: bool(process.env.PROXY_ENABLED, true),
  proxyAllowedHosts: list(process.env.PROXY_ALLOWED_HOSTS),
  downloadAllowedHosts: list(process.env.DOWNLOAD_ALLOWED_HOSTS),

  tmdb: {
    enabled: bool(process.env.TMDB_ENABLED, true),
    apiKey: process.env.TMDB_API_KEY || '',
    baseUrl: (process.env.TMDB_BASE_URL || 'https://api.themoviedb.org/3').replace(/\/$/, ''),
    imageBase: (process.env.TMDB_IMAGE_BASE || 'https://image.tmdb.org/t/p').replace(/\/$/, ''),
    language: process.env.TMDB_LANGUAGE || 'en-US',
  },

  // Generic adapter for ANY upstream API the operator is authorized to use.
  // No third-party client secrets are bundled or defaulted.
  upstream: {
    enabled: bool(process.env.UPSTREAM_ENABLED, false),
    id: process.env.UPSTREAM_ID || 'authorized-upstream',
    displayName: process.env.UPSTREAM_DISPLAY_NAME || 'Authorized Upstream',
    baseUrls: list(process.env.UPSTREAM_BASE_URLS),
    hostParam: process.env.UPSTREAM_HOST_PARAM || '',
    hostValue: process.env.UPSTREAM_HOST_VALUE || '',
    bearerToken: process.env.UPSTREAM_BEARER_TOKEN || '',
    apiKeyHeader: process.env.UPSTREAM_API_KEY_HEADER || '',
    apiKeyValue: process.env.UPSTREAM_API_KEY_VALUE || '',
    userAgent: process.env.UPSTREAM_USER_AGENT || 'MoviesPro/1.0',
    signingAlgorithm: process.env.UPSTREAM_SIGNING_ALGORITHM || 'none',
    signingSecret: process.env.UPSTREAM_SIGNING_SECRET || '',
    signingHeader: process.env.UPSTREAM_SIGNING_HEADER || 'x-tr-signature',
    signingFormat: process.env.UPSTREAM_SIGNING_FORMAT || 'ts|2|hmac',
    authModule: process.env.UPSTREAM_AUTH_MODULE || '',
    catalogPaths: {
      discover: process.env.UPSTREAM_PATH_DISCOVER || '',
      search: process.env.UPSTREAM_PATH_SEARCH || '',
      detail: process.env.UPSTREAM_PATH_DETAIL || '',
      recommendations: process.env.UPSTREAM_PATH_RECOMMENDATIONS || '',
      playInfo: process.env.UPSTREAM_PATH_PLAY_INFO || '',
      resource: process.env.UPSTREAM_PATH_RESOURCE || '',
      captions: process.env.UPSTREAM_PATH_CAPTIONS || '',
    },
  },
};

export function publicConfig() {
  return {
    name: 'MoviesPro',
    version: '1.0.0',
    authRequired: Boolean(config.authSecret),
    cacheTtlSeconds: config.cacheTtlSeconds,
    proxyEnabled: config.proxyEnabled,
    proxyAllowedHosts: config.proxyAllowedHosts,
    downloadAllowedHosts: config.downloadAllowedHosts,
    providers: [
      { id: 'tmdb', enabled: config.tmdb.enabled && Boolean(config.tmdb.apiKey), role: 'metadata' },
      { id: config.upstream.id, enabled: config.upstream.enabled && config.upstream.baseUrls.length > 0, role: 'metadata+playback' },
    ],
  };
}
