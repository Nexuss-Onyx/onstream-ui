import crypto from 'node:crypto';
import { config } from '../config.js';
import { unauthorized } from '../errors.js';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data, secret) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

export function issueToken(payload, ttlSeconds = 86400) {
  if (!config.authSecret) throw unauthorized('AUTH_SECRET is not configured');
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  const signature = sign(`${header}.${body}`, config.authSecret);
  return `${header}.${body}.${signature}`;
}

export function verifyToken(token) {
  if (!config.authSecret) throw unauthorized('AUTH_SECRET is not configured');
  const parts = String(token || '').replace(/^Bearer\s+/i, '').split('.');
  if (parts.length !== 3) throw unauthorized('Invalid token');
  const [header, body, signature] = parts;
  const expected = sign(`${header}.${body}`, config.authSecret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw unauthorized('Invalid signature');
  let claims;
  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw unauthorized('Malformed token');
  }
  if (claims.exp && claims.exp < Math.floor(Date.now() / 1000)) throw unauthorized('Token expired');
  return claims;
}

export function authMiddleware(req, res, next) {
  if (!config.authSecret) return next(); // auth disabled when no secret configured
  try {
    req.auth = verifyToken(req.headers.authorization);
    next();
  } catch (err) {
    next(err);
  }
}
