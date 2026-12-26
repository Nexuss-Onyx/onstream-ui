import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { upstreamError } from '../errors.js';

const SAFE_OPERATIONS = new Set([
  'search', 'suggest', 'detail', 'seasonInfo', 'playInfo', 'resource', 'captions',
  'discover', 'trending', 'recommendations', 'bottomTab', 'tabOperating', 'manifest', 'clientConfig',
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function safeIdentifier(value, fallback) {
  const text = String(value || '');
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(text) ? text : fallback;
}

function safeOperation(value) {
  return SAFE_OPERATIONS.has(value) ? value : 'other';
}

function safeHostname(url) {
  try { return new URL(url).hostname.toLowerCase(); }
  catch { return 'unknown'; }
}

function safeMethod(value) {
  const method = String(value || '').toUpperCase();
  return ['GET', 'POST', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(method) ? method : 'OTHER';
}

function attachDiagnostics(error, correlationId, status) {
  if (!correlationId) return error;
  error.correlationId = correlationId;
  error.details = {
    ...(error.details || {}),
    correlationId,
    upstreamStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
  };
  return error;
}

function logUpstreamFailure({ provider, operation, correlationId, url, method, status, attempts, failureKind }) {
  if (!provider || !correlationId) return;
  const record = {
    event: 'upstream_request_failed',
    correlationId,
    provider: safeIdentifier(provider, 'upstream'),
    operation: safeOperation(operation),
    upstreamHost: safeHostname(url),
    method: safeMethod(method),
    upstreamStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
    attempts,
    failureKind: ['http', 'network_or_timeout', 'invalid_response'].includes(failureKind)
      ? failureKind
      : 'network_or_timeout',
  };
  try {
    console.error('[OnStream] upstream_request_failed', JSON.stringify(record));
  } catch {
    // Diagnostics must never change the request result.
  }
}

function httpFailure(label, status, correlationId) {
  const error = upstreamError(label, status, 'upstream request failed');
  error.upstreamStatus = status;
  return attachDiagnostics(error, correlationId, status);
}

/**
 * Bounded JSON HTTP client. Redirects are rejected rather than followed so an
 * upstream cannot silently change the authorized host. Generic retries are
 * operator-configurable; source-backed 429 retry is opt-in per BFF request.
 */
export async function fetchJson(url, {
  method = 'GET',
  headers = {},
  body = undefined,
  timeoutMs = config.requestTimeoutMs,
  retries = config.maxRetries,
  retry429Once = false,
  label = 'upstream',
  diagnosticsProvider = '',
  operation = '',
} = {}) {
  const boundedRetries = Math.min(5, Math.max(0, Number.isInteger(retries) ? retries : 0));
  const correlationId = diagnosticsProvider ? randomUUID() : null;
  let genericAttempt = 0;
  let requestAttempts = 0;
  let retried429 = false;
  let lastStatus = 0;
  let lastFailureKind = 'network_or_timeout';

  while (genericAttempt <= boundedRetries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    requestAttempts++;
    lastStatus = 0;
    lastFailureKind = 'network_or_timeout';
    try {
      const res = await fetch(url, {
        method,
        headers: { accept: 'application/json', ...headers },
        body,
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);
      lastStatus = res.status;
      lastFailureKind = 'invalid_response';

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {});
        logUpstreamFailure({
          provider: diagnosticsProvider, operation, correlationId, url, method,
          status: res.status, attempts: requestAttempts, failureKind: 'http',
        });
        throw httpFailure(label, res.status, correlationId);
      }
      if (res.status === 429 && retry429Once && !retried429) {
        retried429 = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        if (res.status >= 400 && res.status < 500) {
          logUpstreamFailure({
            provider: diagnosticsProvider, operation, correlationId, url, method,
            status: res.status, attempts: requestAttempts, failureKind: 'http',
          });
          throw httpFailure(label, res.status, correlationId);
        }
        lastFailureKind = 'http';
        throw new Error(`HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.code === 'UPSTREAM_ERROR') throw err;
      if (genericAttempt >= boundedRetries) break;
      await sleep(150 * 2 ** genericAttempt);
      genericAttempt++;
    }
  }

  const failure = upstreamError(label, lastStatus, 'network, timeout, or server failure');
  if (lastStatus) failure.upstreamStatus = lastStatus;
  attachDiagnostics(failure, correlationId, lastStatus);
  logUpstreamFailure({
    provider: diagnosticsProvider, operation, correlationId, url, method,
    status: lastStatus, attempts: requestAttempts, failureKind: lastFailureKind,
  });
  throw failure;
}

/** Try explicitly configured bases in order, but never fail over on auth or rate-limit responses. */
export async function fetchJsonFailover(bases, buildPath, opts = {}) {
  let lastErr;
  for (const base of bases) {
    try {
      return await fetchJson(`${base.replace(/\/$/, '')}${buildPath(base)}`, opts);
    } catch (err) {
      lastErr = err;
      if ([401, 403, 429].includes(err?.upstreamStatus)) throw err;
    }
  }
  const failure = upstreamError(opts.label || 'upstream', lastErr?.upstreamStatus || 0, lastErr?.details?.message || 'all configured hosts failed');
  if (lastErr?.correlationId) {
    failure.upstreamStatus = lastErr.upstreamStatus || 0;
    attachDiagnostics(failure, lastErr.correlationId, lastErr.upstreamStatus);
  }
  throw failure;
}
