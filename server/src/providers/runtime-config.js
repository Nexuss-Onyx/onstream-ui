import { config } from '../config.js';

const AONEROOM_CONFIG_BASE = 'https://api6.aoneroom.com';
const ALLOWED_AONEROOM_HOSTS = new Set([
  'api6.aoneroom.com',
  'api4sg.aoneroom.com',
  'api5.aoneroom.com',
  'api4.aoneroom.com',
  'api3.aoneroom.com',
]);
const MAX_CONFIG_BYTES = 64 * 1024;
const SUCCESS_TTL_MS = 5 * 60 * 1000;
const FAILURE_TTL_MS = 30 * 1000;
const CONFIG_PATH = '/v2/client-config';

let cached = null;
let inFlight = null;
let nextAttemptAt = 0;
let lastStatus = { available: false, state: 'not-fetched', fetchedAt: null };

function isTestLoopback(url) {
  return config.env === 'test'
    && ['127.0.0.1', 'localhost', '::1'].includes(url.hostname)
    && url.protocol === 'http:';
}

function validateConfigUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  const allowedHost = ALLOWED_AONEROOM_HOSTS.has(url.hostname.toLowerCase());
  if (url.username || url.password || url.search || url.hash) return null;
  if (!isTestLoopback(url) && (url.protocol !== 'https:' || !allowedHost)) return null;
  if (url.pathname !== CONFIG_PATH) return null;
  return url;
}

function baseFromRuntimeValue(value, sourceUrl) {
  if (value == null || value === '') return sourceUrl.origin;
  let url;
  try { url = new URL(String(value)); } catch { return null; }
  if (url.username || url.password || url.search || url.hash) return null;
  if (isTestLoopback(url)) return url.origin;
  if (url.protocol !== 'https:' || !ALLOWED_AONEROOM_HOSTS.has(url.hostname.toLowerCase())) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  return url.origin;
}

async function readBoundedJson(response) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_CONFIG_BYTES) throw new Error('config-too-large');
  if (!response.body) return {};
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_CONFIG_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error('config-too-large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function stringValue(value, maxLength = 4096) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return text.length <= maxLength ? text : '';
}

function normalizePayload(payload, sourceUrl) {
  const root = payload && typeof payload === 'object' ? payload : {};
  const data = root.data && typeof root.data === 'object' ? root.data : root;
  const baseValue = data.baseUrl ?? data.base_url;
  const baseUrl = baseFromRuntimeValue(baseValue, sourceUrl);
  const gatewaySecret = stringValue(data.gatewaySecret ?? data.gateway_secret);
  const authorizationToken = stringValue(data.authorizationToken ?? data.authorization_token);
  const clientInformationRaw = data.clientInformation ?? data.client_information;
  const clientInformation = typeof clientInformationRaw === 'string'
    ? stringValue(clientInformationRaw, 2048)
    : clientInformationRaw && typeof clientInformationRaw === 'object'
      ? JSON.stringify(clientInformationRaw).slice(0, 2048)
      : '';
  const userAgent = stringValue(data.userAgent ?? data.user_agent, 512);
  if (!baseUrl || (!gatewaySecret && !authorizationToken)) return null;
  return { baseUrl, gatewaySecret, authorizationToken, clientInformation, userAgent };
}

function candidateUrls() {
  const upstream = config.upstream;
  if (upstream.runtimeConfigUrl) {
    const exact = validateConfigUrl(upstream.runtimeConfigUrl);
    return exact ? [exact] : [];
  }
  const bases = upstream.enabled && upstream.baseUrls.length
    ? upstream.baseUrls
    : [AONEROOM_CONFIG_BASE];
  const path = upstream.catalogPaths.clientConfig || CONFIG_PATH;
  return bases.map((base) => {
    try {
      const url = new URL(path.startsWith('/') ? path : `/${path}`, `${base.replace(/\/$/, '')}/`);
      return validateConfigUrl(url.href);
    } catch { return null; }
  }).filter(Boolean);
}

async function requestConfig(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(config.requestTimeoutMs, 10000));
  try {
    const response = await fetch(url.href, {
      method: 'GET',
      headers: { accept: 'application/json', 'user-agent': 'MoviesPro/1.0' },
      redirect: 'manual',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`config-http-${response.status}`);
    return await readBoundedJson(response);
  } finally {
    clearTimeout(timer);
  }
}

export async function loadRuntimeConfig({ force = false } = {}) {
  if (!config.upstream.runtimeConfigEnabled) {
    lastStatus = { available: false, state: 'disabled', fetchedAt: new Date().toISOString() };
    return null;
  }
  if (!force && cached && cached.expiresAt > Date.now()) return cached.value;
  if (!force && nextAttemptAt > Date.now()) return null;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const urls = candidateUrls();
    if (!urls.length) {
      lastStatus = { available: false, state: 'invalid-config-url', fetchedAt: new Date().toISOString() };
      nextAttemptAt = Date.now() + FAILURE_TTL_MS;
      return null;
    }
    for (const url of urls) {
      try {
        const payload = await requestConfig(url);
        const value = normalizePayload(payload, url);
        if (!value) throw new Error('config-fields-missing');
        const fetchedAt = new Date().toISOString();
        cached = { value, expiresAt: Date.now() + SUCCESS_TTL_MS };
        nextAttemptAt = 0;
        lastStatus = {
          available: true,
          state: 'ready',
          fetchedAt,
          baseHost: new URL(value.baseUrl).hostname,
          hasGatewaySecret: Boolean(value.gatewaySecret),
          hasAuthorizationToken: Boolean(value.authorizationToken),
          hasClientInformation: Boolean(value.clientInformation),
        };
        return value;
      } catch {
        // Do not retain or emit upstream bodies, request URLs, or credential material.
      }
    }
    cached = null;
    nextAttemptAt = Date.now() + FAILURE_TTL_MS;
    lastStatus = { available: false, state: 'unavailable', fetchedAt: new Date().toISOString() };
    return null;
  })().finally(() => { inFlight = null; });

  return inFlight;
}

export function runtimeConfigStatus() {
  if (cached && cached.expiresAt <= Date.now()) cached = null;
  if (cached) return { ...lastStatus, available: true };
  return { ...lastStatus, available: false };
}

export function clearRuntimeConfigCache() {
  cached = null;
  inFlight = null;
  nextAttemptAt = 0;
  lastStatus = { available: false, state: 'not-fetched', fetchedAt: null };
}
