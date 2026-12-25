import crypto from 'node:crypto';
import fs from 'node:fs';
import { config } from '../config.js';
import { providerNotConfigured, badRequest } from '../errors.js';
import { fetchJson, fetchJsonFailover } from '../utils/http.js';
import { normalizePage, normalizeTitle, normalizeStream, normalizeSubtitle } from '../engine/normalize.js';
import { loadRuntimeConfig, runtimeConfigStatus } from './runtime-config.js';

const u = () => config.upstream;
const DYNAMIC_PATHS = {
  search: '/wefeed-mobile-bff/subject-api/search/v2',
  suggest: '/wefeed-mobile-bff/subject-api/search/suggest',
  detail: '/wefeed-mobile-bff/subject-api/get',
  seasonInfo: '/wefeed-mobile-bff/subject-api/season-info',
  playInfo: '/wefeed-mobile-bff/subject-api/play-info',
  resource: '/wefeed-mobile-bff/subject-api/resource',
  captions: '/wefeed-mobile-bff/subject-api/get-stream-captions',
};
const DYNAMIC_METHODS = {
  search: 'POST',
  suggest: 'GET',
  detail: 'GET',
  seasonInfo: 'GET',
  playInfo: 'GET',
  resource: 'GET',
  captions: 'GET',
};
const DYNAMIC_CAPABILITIES = ['search', 'suggest', 'detail', 'seasonInfo', 'playInfo', 'resource', 'captions'];
const ARRAY_KEYS = ['results', 'items', 'captions', 'subtitles', 'ext_captions', 'list', 'videos', 'sources', 'streams'];
const QUERY_VARS = new Set(['id', 'query', 'season', 'episode', 'page', 'resourceId', 'streamId', 'subjectId', 'keyword', 'limit', 'se', 'ep', 'tabId', 'rating', 'everyoneSearch', 'room']);

const manualReady = () => u().enabled && u().baseUrls.length > 0;

function pathFrom(template, vars) {
  if (!template) return null;
  return template.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(vars[k] ?? '')));
}

function buildHeaders(method, path, c) {
  const headers = { 'user-agent': c.userAgent };
  if (c.hostValue && c.hostParam === 'header') headers['x-host'] = c.hostValue;
  if (c.bearerToken) headers.authorization = `Bearer ${c.bearerToken}`;
  if (c.apiKeyHeader && c.apiKeyValue) headers[c.apiKeyHeader] = c.apiKeyValue;
  if (c.runtime?.clientInformation) headers['x-client-info'] = c.runtime.clientInformation;
  if (c.signingAlgorithm !== 'none' && c.signingSecret) {
    const ts = String(Date.now());
    const alg = c.signingAlgorithm.toLowerCase() === 'hmac-md5' ? 'md5' : 'sha256';
    const msg = `${method.toUpperCase()}\n${path}`;
    const hex = crypto.createHmac(alg, c.signingSecret).update(msg).digest('hex');
    headers[c.signingHeader] = c.signingFormat === 'ts|2|hmac' ? `${ts}|2|${hex}` : `${ts}|${hex}`;
  }
  return headers;
}

function addIfPresent(query, key, value) {
  if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
}

function dynamicRequest(operation, vars) {
  const query = new URLSearchParams();
  const body = {};
  const host = 'moviebox.ph';
  switch (operation) {
    case 'search':
      query.set('host', host);
      body.keyword = String(vars.query || vars.keyword || '').trim();
      body.page = Number(vars.page) || 1;
      body.perPage = 10;
      for (const key of ['tabId', 'sortBy', 'order', 'yearMin', 'yearMax', 'genres', 'countries', 'hasResourceOnly']) {
        if (vars[key] !== undefined && vars[key] !== '') body[key] = vars[key];
      }
      break;
    case 'suggest':
      query.set('host', host);
      addIfPresent(query, 'keyword', vars.keyword);
      addIfPresent(query, 'limit', vars.limit ?? 10);
      break;
    case 'detail':
      query.set('host', host);
      addIfPresent(query, 'subjectId', vars.id ?? vars.subjectId);
      query.set('se', '0');
      break;
    case 'seasonInfo':
      query.set('host', host);
      addIfPresent(query, 'subjectId', vars.id ?? vars.subjectId);
      break;
    case 'playInfo':
      query.set('host', host);
      addIfPresent(query, 'subjectId', vars.id ?? vars.subjectId);
      addIfPresent(query, 'se', vars.se ?? vars.season);
      addIfPresent(query, 'ep', vars.ep ?? vars.episode);
      break;
    case 'resource':
      query.set('host', host);
      addIfPresent(query, 'subjectId', vars.id ?? vars.subjectId);
      addIfPresent(query, 'page', vars.page ?? 1);
      addIfPresent(query, 'perPage', vars.perPage ?? 10);
      addIfPresent(query, 'all', vars.all ?? 0);
      for (const key of ['startPosition', 'endPosition', 'pagerMode', 'resolution']) addIfPresent(query, key, vars[key]);
      addIfPresent(query, 'se', vars.se ?? vars.season);
      addIfPresent(query, 'epFrom', vars.epFrom ?? vars.episode);
      addIfPresent(query, 'epTo', vars.epTo ?? vars.episode);
      break;
    case 'captions':
      query.set('host', host);
      addIfPresent(query, 'subjectId', vars.id ?? vars.subjectId);
      addIfPresent(query, 'streamId', vars.streamId);
      break;
    default:
      throw providerNotConfigured(operation, 'The documented request contract is not established for runtime-config mode');
  }
  return { query, body };
}

async function activeUpstream() {
  const c = u();
  if (manualReady()) return { ...c, dynamic: false };
  const runtime = await loadRuntimeConfig();
  if (!runtime) {
    throw providerNotConfigured('Aoneroom runtime configuration', 'GET /v2/client-config is currently unavailable');
  }
  return {
    ...c,
    enabled: true,
    baseUrls: [runtime.baseUrl],
    hostParam: 'host',
    hostValue: 'moviebox.ph',
    bearerToken: runtime.authorizationToken,
    apiKeyHeader: '',
    apiKeyValue: '',
    userAgent: runtime.userAgent || 'MoviesPro/1.0',
    signingAlgorithm: runtime.gatewaySecret ? 'hmac-md5' : 'none',
    signingSecret: runtime.gatewaySecret,
    signingHeader: 'x-tr-signature',
    signingFormat: 'ts|2|hmac',
    runtime,
    dynamic: true,
  };
}

async function call(template, vars = {}, method = 'GET', body = undefined, operation = '') {
  const c = await activeUpstream();
  const dynamic = c.dynamic;
  if (dynamic && !DYNAMIC_METHODS[operation]) {
    throw providerNotConfigured(operation || 'Aoneroom operation', 'This operation is not enabled in runtime-config mode because its request contract is incomplete');
  }
  const effectiveMethod = dynamic ? DYNAMIC_METHODS[operation] : method;
  const effectiveTemplate = dynamic
    ? (c.catalogPaths[operation] || DYNAMIC_PATHS[operation])
    : template;
  const path = pathFrom(effectiveTemplate, vars);
  if (!path) throw badRequest('Upstream path for this operation is not configured');
  const qs = new URLSearchParams();
  let bodyObj = body && typeof body === 'object' ? { ...body } : {};

  if (dynamic) {
    const mapped = dynamicRequest(operation, vars);
    for (const [key, value] of mapped.query) qs.set(key, value);
    bodyObj = mapped.body;
  } else {
    if (c.hostValue) {
      if (c.hostParam && c.hostParam !== 'header') qs.set(c.hostParam, c.hostValue);
    }
    for (const [k, v] of Object.entries(vars)) {
      if (v == null || v === '' || path.includes(`{${k}}`)) continue;
      if (effectiveMethod === 'POST' && QUERY_VARS.has(k) && k !== 'id') bodyObj[k] = v;
      else if (effectiveMethod === 'GET' && QUERY_VARS.has(k)) qs.set(k, String(v));
    }
  }

  const fullPath = `${path.startsWith('/') ? path : `/${path}`}${qs.toString() ? `?${qs}` : ''}`;
  const opts = {
    method: effectiveMethod,
    headers: buildHeaders(effectiveMethod, path, c),
    label: c.displayName,
  };
  if (effectiveMethod !== 'GET' && effectiveMethod !== 'HEAD') {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(bodyObj);
  }
  return fetchJsonFailover(c.baseUrls, () => fullPath, opts);
}

const unwrap = (data) => {
  if (Array.isArray(data)) return data;
  const obj = data?.data && !Array.isArray(data.data) ? data.data : data;
  for (const key of ARRAY_KEYS) if (Array.isArray(obj?.[key])) return obj[key];
  return [];
};

function normalizeDynamicDetail(data, providerId) {
  const raw = data?.data || data;
  return { ...normalizeTitle(raw, providerId), raw };
}

export const upstreamProvider = {
  get id() { return u().id; },
  get displayName() { return manualReady() ? u().displayName : 'Aoneroom (runtime config)'; },
  get role() { return 'metadata+playback'; },
  get capabilities() { return manualReady() ? ['discover', 'trending', 'search', 'detail', 'recommendations', 'suggest', 'seasonInfo', 'playInfo', 'resource', 'captions'] : [...DYNAMIC_CAPABILITIES]; },

  ready() {
    return manualReady() || runtimeConfigStatus().available;
  },
  async ensureReady() {
    if (manualReady()) return true;
    return Boolean(await loadRuntimeConfig());
  },
  configuredPaths() {
    if (manualReady()) return Object.fromEntries(Object.entries(u().catalogPaths).map(([key, value]) => [key, Boolean(value)]));
    return Object.fromEntries(DYNAMIC_CAPABILITIES.map((key) => [key, Boolean(u().catalogPaths[key] || DYNAMIC_PATHS[key])]));
  },

  /** Fetches only the documented unsigned client-config endpoint; credentials stay server-side. */
  async runtimeConfig({ force = false } = {}) {
    return loadRuntimeConfig({ force });
  },
  tabs() {
    try {
      return JSON.parse(fs.readFileSync(u().tabsFile, 'utf8'));
    } catch {
      return { bottomTabs: [] };
    }
  },
  async bootstrap({ force = false } = {}) {
    if (force) await loadRuntimeConfig({ force: true });
    else await loadRuntimeConfig();
    const c = u();
    const runtimeStatus = runtimeConfigStatus();
    const out = {
      provider: c.id,
      displayName: this.displayName,
      ready: this.ready(),
      source: manualReady() ? 'operator-config' : 'runtime-config',
      capabilities: this.capabilities,
      tabs: this.tabs(),
      configuredPaths: this.configuredPaths(),
      runtimeConfig: runtimeStatus,
      bottomTab: null,
      tabOperating: null,
      manifest: null,
    };
    // Preserve the operator-configured bootstrap contract. Dynamic mode fetches only
    // /v2/client-config until a user invokes an independently supported API action.
    if (manualReady()) {
      for (const [key, template] of [['bottomTab', c.catalogPaths.bottomTab], ['tabOperating', c.catalogPaths.tabOperating], ['manifest', c.catalogPaths.manifest]]) {
        if (!template) continue;
        try { out[key] = await call(template, {}, 'GET', undefined, key); }
        catch { /* optional configured bootstrap endpoint */ }
      }
    }
    return out;
  },

  async discover({ page = 1, tabId } = {}) {
    if (!manualReady()) throw providerNotConfigured('discover', 'The Aoneroom list request body is not fully established in the reviewed source');
    const data = await call(u().catalogPaths.discover, { page, tabId }, u().methods.discover, undefined, 'discover');
    return normalizePage(unwrap(data).map((r) => ({ ...r, _extras: r })), this.id, page);
  },
  async trending({ page = 1, timeWindow } = {}) {
    if (!manualReady()) throw providerNotConfigured('trending', 'The Aoneroom trending request body fields are not fully established in the reviewed source');
    const data = await call(u().catalogPaths.trending, { page, timeWindow }, u().methods.trending, undefined, 'trending');
    return normalizePage(unwrap(data), this.id, page);
  },
  async search({ query, page = 1, ...filters }) {
    const data = await call(u().catalogPaths.search, { query, page, ...filters }, u().methods.search, undefined, 'search');
    return normalizePage(unwrap(data), this.id, page);
  },
  async suggest({ keyword, limit = 10 }) {
    const data = await call(u().catalogPaths.suggest, { keyword, limit }, 'GET', undefined, 'suggest');
    return { suggestions: unwrap(data) };
  },
  async detail({ id, mediaType, season, episode }) {
    const data = await call(u().catalogPaths.detail, { id, mediaType, season, episode }, u().methods.detail, undefined, 'detail');
    return normalizeDynamicDetail(data, this.id);
  },
  async seasonInfo({ id }) {
    const data = await call(u().catalogPaths.seasonInfo, { id }, 'GET', undefined, 'seasonInfo');
    return data?.data || data;
  },
  async recommendations({ id, page = 1 }) {
    if (!manualReady()) throw providerNotConfigured('recommendations', 'The Aoneroom recommendation body is documented, but runtime-config integration is not enabled for this operation yet');
    const data = await call(u().catalogPaths.recommendations, { id, page }, u().methods.recommendations, undefined, 'recommendations');
    return normalizePage(unwrap(data), this.id, page);
  },
  async playInfo({ id, season, episode, streamId }) {
    const data = await call(u().catalogPaths.playInfo, { id, season, episode, streamId }, u().methods.playInfo, undefined, 'playInfo');
    return data?.data || data;
  },
  async resource({ id, season, episode, resourceId, resolution, page = 1 }) {
    const data = await call(u().catalogPaths.resource, { id, season, episode, resourceId, resolution, page }, u().methods.resource, undefined, 'resource');
    return data?.data || data;
  },
  async captions({ id, season, episode, streamId, resourceId }) {
    const data = await call(u().catalogPaths.captions, { id, season, episode, streamId, resourceId }, u().methods.captions, undefined, 'captions');
    return unwrap(data).map(normalizeSubtitle).filter(Boolean);
  },
};

/** Extract stream descriptors from a conventional upstream play-info/resource payload. */
export function streamsFromUpstream(payload, providerId) {
  const list = Array.isArray(payload?.streams)
    ? payload.streams
    : Array.isArray(payload?.data?.streams)
      ? payload.data.streams
      : Array.isArray(payload?.sources)
        ? payload.sources
        : [];
  const url = payload?.video_url || payload?.stream_url || payload?.url;
  const items = list.length ? list : url ? [{ url }] : [];
  return items.map((stream) => normalizeStream(stream, providerId)).filter((stream) => stream.url);
}
