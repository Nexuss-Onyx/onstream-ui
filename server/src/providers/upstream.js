import crypto from 'node:crypto';
import fs from 'node:fs';
import { config } from '../config.js';
import { providerNotConfigured, badRequest } from '../errors.js';
import { fetchJsonFailover } from '../utils/http.js';
import { normalizePage, normalizeTitle, normalizeStream, normalizeSubtitle } from '../engine/normalize.js';
import { loadRuntimeConfig, runtimeConfigStatus } from './runtime-config.js';
import { resolveClientInformation } from './client-info.js';

const u = () => config.upstream;
export const NATIVE_RUNTIME_BFF_BASE_URL = 'https://api6.aoneroom.com';

export function selectRuntimeBffBaseUrl(configBaseUrl, environment = config.env) {
  return environment === 'test' ? configBaseUrl : NATIVE_RUNTIME_BFF_BASE_URL;
}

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

function decodeGatewaySecret(value) {
  if (typeof value !== 'string' || !value || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) return null;
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Buffer.from(normalized, 'base64');
    return bytes.length ? bytes : null;
  } catch {
    return null;
  }
}

function runtimeRequestReady() {
  return Boolean(decodeGatewaySecret(u().gatewaySecretB64));
}

function pathFrom(template, vars) {
  if (!template) return null;
  return template.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(vars[k] ?? '')));
}

function buildHeaders(method, path, c) {
  if (c.dynamic) {
    const timestamp = String(Date.now());
    const headers = {
      'user-agent': 'okhttp/4.12.0',
      'x-play-mode': '2',
      'x-family-mode': '0',
      'x-idle-data': '1',
      'x-client-info': c.clientInformation,
      'x-client-status': '0',
    };
    const secret = decodeGatewaySecret(c.gatewaySecretB64);
    if (!secret) throw providerNotConfigured('OnStream signing', 'The server-side signing material is unavailable');
    const signedPath = path.startsWith('/') ? path : `/${path}`;
    const digest = crypto.createHmac('md5', secret)
      .update(`${method.toUpperCase()}\n${signedPath}`)
      .digest('base64');
    headers['x-tr-signature'] = `${timestamp}|2|${digest}`;

    if (c.authorizationToken) {
      headers.authorization = `Bearer ${c.authorizationToken}`;
    } else {
      const tokenDigest = crypto.createHash('md5')
        .update([...timestamp].reverse().join(''))
        .digest('hex');
      headers['x-client-token'] = `${timestamp},${tokenDigest}`;
    }
    return headers;
  }

  const headers = { 'user-agent': c.userAgent };
  if (c.hostValue && c.hostParam === 'header') headers['x-host'] = c.hostValue;
  if (c.bearerToken) headers.authorization = `Bearer ${c.bearerToken}`;
  if (c.apiKeyHeader && c.apiKeyValue) headers[c.apiKeyHeader] = c.apiKeyValue;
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

function addIntegerFilter(filters, key, value) {
  if (value === undefined || value === null || value === '') return;
  if (typeof value === 'string' && !/^-?\d+$/.test(value)) return;
  const number = Number(value);
  if (Number.isInteger(number) && number >= -2147483648 && number <= 2147483647) filters[key] = number;
}

function listFilter(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const items = (Array.isArray(value) ? value : [value]).filter((item) => item !== undefined && item !== null && item !== '');
  return items.length ? items : undefined;
}

function searchFilters(vars) {
  const filters = {};
  addIntegerFilter(filters, 'yearMin', vars.yearMin);
  addIntegerFilter(filters, 'yearMax', vars.yearMax);
  const genres = listFilter(vars.genres);
  if (genres) filters.genre = genres;
  const countries = listFilter(vars.countries);
  if (countries) filters.country = countries;
  if (vars.hasResourceOnly === true || vars.hasResourceOnly === 1 || ['true', '1'].includes(String(vars.hasResourceOnly).toLowerCase())) {
    filters.hasResourceOnly = true;
  }
  return filters;
}

function dynamicRequest(operation, vars) {
  const query = new URLSearchParams();
  const body = {};
  const host = 'moviebox.ph';
  switch (operation) {
    case 'search':
      body.keyword = String(vars.query || vars.keyword || '').trim();
      body.page = Number(vars.page) || 1;
      body.perPage = 10;
      for (const key of ['tabId', 'sortBy', 'order']) {
        if (vars[key] !== undefined && vars[key] !== '') body[key] = vars[key];
      }
      const filters = searchFilters(vars);
      if (Object.keys(filters).length) body.filters = filters;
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

async function activeUpstream(requestProfile) {
  const c = u();
  if (manualReady()) return { ...c, dynamic: false };
  const runtime = await loadRuntimeConfig();
  if (!runtime) {
    throw providerNotConfigured('OnStream runtime configuration', 'GET /v2/client-config did not return the observed routing-document schema');
  }
  const clientInformation = resolveClientInformation(requestProfile);
  const signingSecret = decodeGatewaySecret(c.gatewaySecretB64);
  if (!signingSecret || !clientInformation) {
    const reasons = [];
    if (!signingSecret) reasons.push('valid server-side signing material is required');
    if (!clientInformation) reasons.push('a valid Android runtime profile is required for this request');
    throw providerNotConfigured('OnStream BFF requests', reasons.join('; '));
  }
  return {
    ...c,
    enabled: true,
    baseUrls: [selectRuntimeBffBaseUrl(runtime.configBaseUrl)],
    hostParam: 'host',
    hostValue: 'moviebox.ph',
    bearerToken: '',
    apiKeyHeader: '',
    apiKeyValue: '',
    userAgent: 'okhttp/4.12.0',
    gatewaySecretB64: c.gatewaySecretB64,
    clientInformation: clientInformation.json,
    clientInfoSource: clientInformation.source,
    clientInfoSynthetic: clientInformation.synthetic,
    clientInfoProfileHash: clientInformation.profileHash,
    authorizationToken: c.authorizationToken,
    dynamic: true,
  };
}

async function call(template, vars = {}, method = 'GET', body = undefined, operation = '', requestProfile = null) {
  const c = await activeUpstream(requestProfile);
  const dynamic = c.dynamic;
  if (dynamic && !DYNAMIC_METHODS[operation]) {
    throw providerNotConfigured(operation || 'OnStream operation', 'This operation is not enabled in runtime-config mode because its request contract is incomplete');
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
    if (c.hostValue && c.hostParam !== 'header') qs.set(c.hostParam, c.hostValue);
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
    diagnosticsProvider: 'authorized-upstream',
    operation,
    retries: dynamic ? 0 : config.maxRetries,
    retry429Once: dynamic,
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
  get displayName() { return manualReady() ? u().displayName : 'OnStream runtime'; },
  get role() { return 'metadata+playback'; },
  get capabilities() { return manualReady() ? ['discover', 'trending', 'search', 'detail', 'recommendations', 'suggest', 'seasonInfo', 'playInfo', 'resource', 'captions'] : [...DYNAMIC_CAPABILITIES]; },

  ready() {
    if (manualReady()) return true;
    return config.upstream.runtimeConfigEnabled && runtimeConfigStatus().available && runtimeRequestReady();
  },
  async ensureReady() {
    if (manualReady()) return true;
    const runtime = await loadRuntimeConfig();
    return Boolean(runtime && runtimeRequestReady());
  },
  configuredPaths() {
    if (manualReady()) return Object.fromEntries(Object.entries(u().catalogPaths).map(([key, value]) => [key, Boolean(value)]));
    return Object.fromEntries(DYNAMIC_CAPABILITIES.map((key) => [key, Boolean(u().catalogPaths[key] || DYNAMIC_PATHS[key])]));
  },

  /** Fetch and cache the selected-base routing document; its body stays server-side. */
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
    if (!manualReady()) {
      if (force) await loadRuntimeConfig({ force: true });
      else await loadRuntimeConfig();
    }
    const c = u();
    const runtimeStatus = runtimeConfigStatus();
    const out = {
      provider: c.id,
      displayName: this.displayName,
      ready: this.ready(),
      source: manualReady() ? 'operator-config' : 'runtime-routing-document',
      capabilities: this.capabilities,
      tabs: this.tabs(),
      configuredPaths: this.configuredPaths(),
      runtimeConfig: runtimeStatus,
      bottomTab: null,
      tabOperating: null,
      manifest: null,
    };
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
  async search({ query, page = 1, clientProfile, ...filters }) {
    const data = await call(u().catalogPaths.search, { query, page, ...filters }, u().methods.search, undefined, 'search', clientProfile);
    return normalizePage(unwrap(data), this.id, page);
  },
  async suggest({ keyword, limit = 10, clientProfile }) {
    const data = await call(u().catalogPaths.suggest, { keyword, limit }, 'GET', undefined, 'suggest', clientProfile);
    return { suggestions: unwrap(data) };
  },
  async detail({ id, mediaType, season, episode, clientProfile }) {
    const data = await call(u().catalogPaths.detail, { id, mediaType, season, episode }, u().methods.detail, undefined, 'detail', clientProfile);
    return normalizeDynamicDetail(data, this.id);
  },
  async seasonInfo({ id, clientProfile }) {
    const data = await call(u().catalogPaths.seasonInfo, { id }, 'GET', undefined, 'seasonInfo', clientProfile);
    return data?.data || data;
  },
  async recommendations({ id, page = 1 }) {
    if (!manualReady()) throw providerNotConfigured('recommendations', 'The Aoneroom recommendation body is documented, but runtime-config integration is not enabled for this operation');
    const data = await call(u().catalogPaths.recommendations, { id, page }, u().methods.recommendations, undefined, 'recommendations');
    return normalizePage(unwrap(data), this.id, page);
  },
  async playInfo({ id, season, episode, streamId, clientProfile }) {
    const data = await call(u().catalogPaths.playInfo, { id, season, episode, streamId }, u().methods.playInfo, undefined, 'playInfo', clientProfile);
    return data?.data || data;
  },
  async resource({ id, season, episode, resourceId, resolution, page = 1, clientProfile }) {
    const data = await call(u().catalogPaths.resource, { id, season, episode, resourceId, resolution, page }, u().methods.resource, undefined, 'resource', clientProfile);
    return data?.data || data;
  },
  async captions({ id, season, episode, streamId, resourceId, clientProfile }) {
    const data = await call(u().catalogPaths.captions, { id, season, episode, streamId, resourceId }, u().methods.captions, undefined, 'captions', clientProfile);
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
