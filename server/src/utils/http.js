import { config } from '../config.js';
import { upstreamError } from '../errors.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpFailure(label, status) {
  const error = upstreamError(label, status, 'upstream request failed');
  error.upstreamStatus = status;
  return error;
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
} = {}) {
  const boundedRetries = Math.min(5, Math.max(0, Number.isInteger(retries) ? retries : 0));
  let genericAttempt = 0;
  let retried429 = false;
  let lastStatus = 0;

  while (genericAttempt <= boundedRetries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {});
        throw httpFailure(label, res.status);
      }
      if (res.status === 429 && retry429Once && !retried429) {
        retried429 = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        if (res.status >= 400 && res.status < 500) throw httpFailure(label, res.status);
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
  throw upstreamError(opts.label || 'upstream', lastErr?.upstreamStatus || 0, lastErr?.details?.message || 'all configured hosts failed');
}
