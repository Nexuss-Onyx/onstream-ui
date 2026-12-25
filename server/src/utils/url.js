import { forbidden, badRequest } from '../errors.js';

export function parseUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw badRequest('Invalid URL');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw badRequest('Only credential-free HTTP(S) URLs are accepted');
  }
  return url;
}

export function hostAllowed(raw, allowlist) {
  if (!Array.isArray(allowlist) || allowlist.length === 0) return false;
  const url = parseUrl(raw);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return allowlist.some((entry) => {
    const allowed = String(entry).toLowerCase().replace(/\.$/, '');
    return host === allowed || host.endsWith(`.${allowed}`);
  });
}

export function assertAllowed(raw, allowlist, what = 'URL') {
  if (!hostAllowed(raw, allowlist)) throw forbidden(`${what} host is not allowed`);
  return parseUrl(raw);
}
