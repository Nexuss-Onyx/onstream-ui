import { assertAllowed } from '../utils/url.js';
import { config } from '../config.js';
import { badRequest } from '../errors.js';

/** Convert SRT -> WebVTT for browser/player compatibility. */
export function srtToVtt(text) {
  let out = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  out = out.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  if (!out.startsWith('WEBVTT')) out = `WEBVTT\n\n${out}`;
  return out;
}

/** Fetch an authorized caption file and normalize it to WebVTT. */
export async function fetchSubtitle(rawUrl, headers = {}) {
  assertAllowed(rawUrl, config.proxyAllowedHosts, 'Subtitle');
  const res = await fetch(rawUrl, {
    headers: { ...headers },
    signal: AbortSignal.timeout(config.requestTimeoutMs),
  });
  if (!res.ok) throw badRequest(`Subtitle fetch failed: HTTP ${res.status}`);
  const text = await res.text();
  return {
    contentType: 'text/vtt; charset=utf-8',
    body: text.includes('WEBVTT') || text.includes(' --> ') && text.includes('.') ? text : srtToVtt(text),
  };
}
