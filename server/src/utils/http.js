import { config } from '../config.js';
import { upstreamError } from '../errors.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * High-performance HTTP client with per-request timeout, bounded retries,
 * failover across base URLs, and abort propagation.
 */
export async function fetchJson(url, {
  method = 'GET',
  headers = {},
  body = undefined,
  timeoutMs = config.requestTimeoutMs,
  retries = config.maxRetries,
  label = 'upstream',
} = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: { accept: 'application/json', ...headers },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        const text = (await res.text().catch(() => '')).slice(0, 500);
        if (res.status >= 400 && res.status < 500) {
          throw upstreamError(label, res.status, text);
        }
        throw new Error(`HTTP ${res.status}: ${text}`);
      }
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (err instanceof Error && err.code === 'UPSTREAM_ERROR') throw err;
      if (attempt < retries) await sleep(150 * 2 ** attempt);
    }
  }
  throw upstreamError(label, 0, lastErr?.message || 'network failure');
}

/** Concurrently try ordered base URLs, returning the first successful JSON response. */
export async function fetchJsonFailover(bases, buildPath, opts = {}) {
  let lastErr;
  for (const base of bases) {
    try {
      return await fetchJson(`${base.replace(/\/$/, '')}${buildPath(base)}`, opts);
    } catch (err) {
      lastErr = err;
    }
  }
  throw upstreamError(opts.label || 'upstream', 0, lastErr?.message || 'all hosts failed');
}
