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

function validBase64Secret(value) {
  if (typeof value !== 'string' || !value || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) return false;
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(normalized, 'base64').length > 0;
  } catch {
    return false;
  }
}

export const config = {
  port: int(process.env.PORT, 8787),
  host: process.env.HOST || '0.0.0.0',
  env: process.env.NODE_ENV || 'development',
  authSecret: process.env.AUTH_SECRET || '',
  googleOAuth: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || '',
    allowedEmail: String(process.env.ONSTREAM_GOOGLE_ALLOWED_EMAIL || '').trim().toLowerCase(),
  },
  allowedOrigins: list(process.env.ONSTREAM_ALLOWED_ORIGINS),
  cacheTtlSeconds: int(process.env.CACHE_TTL_SECONDS, 300),
  cacheMaxEntries: int(process.env.CACHE_MAX_ENTRIES, 2000),
  requestTimeoutMs: Math.min(60000, Math.max(1000, int(process.env.REQUEST_TIMEOUT_MS, 20000))),
  maxRetries: Math.min(5, Math.max(0, int(process.env.MAX_RETRIES, 2))),
  proxyEnabled: bool(process.env.PROXY_ENABLED, false),
  proxyAllowedHosts: list(process.env.PROXY_ALLOWED_HOSTS),
  downloadAllowedHosts: list(process.env.DOWNLOAD_ALLOWED_HOSTS),

  tmdb: {
    enabled: bool(process.env.TMDB_ENABLED, true),
    apiKey: process.env.TMDB_API_KEY || '',
    baseUrl: (process.env.TMDB_BASE_URL || 'https://api.themoviedb.org/3').replace(/\/$/, ''),
    imageBase: (process.env.TMDB_IMAGE_BASE || 'https://image.tmdb.org/t/p').replace(/\/$/, ''),
    language: process.env.TMDB_LANGUAGE || 'en-US',
  },

  // Generic operator-configured upstream remains separate from OnStream runtime mode.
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
    runtimeConfigEnabled: bool(process.env.UPSTREAM_RUNTIME_CONFIG_ENABLED, true),
    runtimeConfigUrl: process.env.UPSTREAM_RUNTIME_CONFIG_URL || '',
    gatewaySecretB64: process.env.ONSTREAM_GATEWAY_SECRET || '',
    authorizationToken: process.env.ONSTREAM_AUTHORIZATION_TOKEN || '',
    tabsFile: process.env.UPSTREAM_TABS_FILE || path.resolve(__dirname, '../assets/appTab.json'),
    methods: {
      discover: (process.env.UPSTREAM_METHOD_DISCOVER || 'GET').toUpperCase(),
      trending: (process.env.UPSTREAM_METHOD_TRENDING || 'GET').toUpperCase(),
      search: (process.env.UPSTREAM_METHOD_SEARCH || 'GET').toUpperCase(),
      detail: (process.env.UPSTREAM_METHOD_DETAIL || 'GET').toUpperCase(),
      recommendations: (process.env.UPSTREAM_METHOD_RECOMMENDATIONS || 'GET').toUpperCase(),
      playInfo: (process.env.UPSTREAM_METHOD_PLAY_INFO || 'GET').toUpperCase(),
      resource: (process.env.UPSTREAM_METHOD_RESOURCE || 'GET').toUpperCase(),
      captions: (process.env.UPSTREAM_METHOD_CAPTIONS || 'GET').toUpperCase(),
    },
    catalogPaths: {
      clientConfig: process.env.UPSTREAM_PATH_CLIENT_CONFIG || '',
      bottomTab: process.env.UPSTREAM_PATH_BOTTOM_TAB || '',
      tabOperating: process.env.UPSTREAM_PATH_TAB_OPERATING || '',
      manifest: process.env.UPSTREAM_PATH_MANIFEST || '',
      discover: process.env.UPSTREAM_PATH_DISCOVER || '',
      trending: process.env.UPSTREAM_PATH_TRENDING || '',
      search: process.env.UPSTREAM_PATH_SEARCH || '',
      suggest: process.env.UPSTREAM_PATH_SUGGEST || '',
      detail: process.env.UPSTREAM_PATH_DETAIL || '',
      seasonInfo: process.env.UPSTREAM_PATH_SEASON_INFO || '',
      recommendations: process.env.UPSTREAM_PATH_RECOMMENDATIONS || '',
      playInfo: process.env.UPSTREAM_PATH_PLAY_INFO || '',
      resource: process.env.UPSTREAM_PATH_RESOURCE || '',
      captions: process.env.UPSTREAM_PATH_CAPTIONS || '',
    },
  },
};

export function publicConfig() {
  const runtimeBootstrapEnabled = config.upstream.runtimeConfigEnabled;
  const operatorUpstreamReady = config.upstream.enabled && config.upstream.baseUrls.length > 0;
  const runtimeRequestConfigured = validBase64Secret(config.upstream.gatewaySecretB64);
  const authSecretConfigured = config.authSecret.length >= 32;
  return {
    name: 'OnStream',
    version: '1.0.0',
    tmdbConfigured: config.tmdb.enabled && Boolean(config.tmdb.apiKey),
    authRequired: true,
    googleAuthConfigured: Boolean(authSecretConfigured && config.googleOAuth.clientId && config.googleOAuth.clientSecret && config.googleOAuth.redirectUri && config.googleOAuth.allowedEmail),
    cacheTtlSeconds: config.cacheTtlSeconds,
    proxyEnabled: config.proxyEnabled,
    proxyAllowedHosts: config.proxyAllowedHosts,
    downloadAllowedHosts: config.downloadAllowedHosts,
    providers: [
      { id: 'tmdb', enabled: config.tmdb.enabled && Boolean(config.tmdb.apiKey), role: 'metadata' },
      { id: config.upstream.id, enabled: runtimeBootstrapEnabled && runtimeRequestConfigured || operatorUpstreamReady, role: 'metadata+playback' },
    ],
    bootstrapAvailable: Boolean(runtimeBootstrapEnabled || operatorUpstreamReady),
  };
}
