import { config } from '../config.js';

const DEFAULT_CONFIG_BASE = 'https://api.filmdoos.com';
const CONFIG_PATH = '/v2/client-config';
const ALLOWED_CONFIG_HOSTS = new Set([
  'api.filmdoos.com',
  'api.mbx1232026.com',
  'api6.aoneroom.com',
  'api4sg.aoneroom.com',
  'api5.aoneroom.com',
  'api4.aoneroom.com',
  'api3.aoneroom.com',
]);
const ROUTING_DOCUMENT_KEYS = [
  'configVersion',
  'fallbackApi',
  'media_resolution',
  'update_config_source',
  'update_config_v2',
];
const MAX_CONFIG_BYTES = 65_536;
const SUCCESS_TTL_MS = 5 * 60 * 1000;
const FAILURE_TTL_MS = 30 * 1000;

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
  const host = url.hostname.toLowerCase();
  if (url.username || url.password || url.search || url.hash) return null;
  if (!isTestLoopback(url) && (url.protocol !== 'https:' || !ALLOWED_CONFIG_HOSTS.has(host))) return null;
  if (url.pathname !== CONFIG_PATH) return null;
  return url;
}

function selectedConfigUrl() {
  const configured = config.upstream.runtimeConfigUrl;
  if (configured) return validateConfigUrl(configured);
  return validateConfigUrl(new URL(CONFIG_PATH, DEFAULT_CONFIG_BASE).href);
}

async function readBoundedJson(response) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_CONFIG_BYTES) throw new Error('config-too-large');
  if (!response.body) throw new Error('config-body-empty');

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

function normalizeRoutingDocument(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const candidates = [payload, payload.data];
  for (const doc of candidates) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) continue;
    if (!ROUTING_DOCUMENT_KEYS.every((key) => Object.hasOwn(doc, key))) continue;
    return structuredClone(doc);
  }
  return null;
}

async function requestRoutingDocument(url) {
  const controller = new AbortController();
  const timeoutMs = Math.min(config.requestTimeoutMs, 10_000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url.href, {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'manual',
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`config-redirect-${response.status}`);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`config-http-${response.status}`);
    }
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
    const url = selectedConfigUrl();
    if (!url) {
      lastStatus = { available: false, state: 'invalid-config-url', fetchedAt: new Date().toISOString() };
      nextAttemptAt = Date.now() + FAILURE_TTL_MS;
      return null;
    }

    try {
      const payload = await requestRoutingDocument(url);
      const document = normalizeRoutingDocument(payload);
      if (!document) throw new Error('routing-document-schema-mismatch');
      const fetchedAt = new Date().toISOString();
      const value = { configBaseUrl: url.origin, document };
      cached = { value, expiresAt: Date.now() + SUCCESS_TTL_MS };
      nextAttemptAt = 0;
      lastStatus = {
        available: true,
        state: 'routing-document-loaded',
        fetchedAt,
        selectedBaseHost: url.hostname,
        documentKeys: ROUTING_DOCUMENT_KEYS,
      };
      return value;
    } catch {
      cached = null;
      nextAttemptAt = Date.now() + FAILURE_TTL_MS;
      lastStatus = { available: false, state: 'unavailable', fetchedAt: new Date().toISOString() };
      return null;
    }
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
