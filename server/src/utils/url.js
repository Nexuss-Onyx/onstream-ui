import { forbidden, badRequest } from '../errors.js';

export function parseUrl(raw) {
  try {
    return new URL(raw);
  } catch {
    throw badRequest('Invalid URL');
  }
}

export function hostAllowed(raw, allowlist) {
  if (Array.isArray(allowlist) && allowlist.length === 0) return true; // no restriction configured
  const u = parseUrl(raw);
  if (!['http:', 'https:'].includes(u.protocol)) return false;
  const host = u.hostname.toLowerCase();
  if (!Array.isArray(allowlist) || allowlist.length === 0) return false;
  return allowlist.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

export function assertAllowed(raw, allowlist, what = 'URL') {
  if (!hostAllowed(raw, allowlist)) throw forbidden(`${what} host is not allowed`);
  return parseUrl(raw);
}
