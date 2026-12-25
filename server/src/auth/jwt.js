import crypto from 'node:crypto';
import { config } from '../config.js';
import { authNotConfigured, forbidden, unauthorized } from '../errors.js';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data, secret) => crypto.createHmac('sha256', secret).update(data).digest('base64url');
const hosted = Boolean(process.env.VERCEL) || config.env === 'production';
const hasUsableAuthSecret = () => Boolean(config.authSecret) && (!hosted || config.authSecret.length >= 32);
const authSecretError = () => authNotConfigured(
  config.authSecret ? 'AUTH_SECRET must be at least 32 characters in hosted environments' : 'AUTH_SECRET is not configured'
);

export function issueToken(payload, ttlSeconds = 900) {
  if (!hasUsableAuthSecret()) throw authSecretError();
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64url(JSON.stringify({
    ...payload,
    iss: 'onstream-api',
    aud: 'onstream-client',
    iat: now,
    exp: now + Math.min(Math.max(ttlSeconds, 60), 3600),
  }));
  const signature = sign(`${header}.${body}`, config.authSecret);
  return `${header}.${body}.${signature}`;
}

export function verifyToken(token) {
  if (!hasUsableAuthSecret()) throw authSecretError();
  const parts = String(token || '').replace(/^Bearer\s+/i, '').split('.');
  if (parts.length !== 3) throw unauthorized('Invalid token');
  const [header, body, signature] = parts;
  const expected = sign(`${header}.${body}`, config.authSecret);
  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (actualBytes.length !== expectedBytes.length || !crypto.timingSafeEqual(actualBytes, expectedBytes)) {
    throw unauthorized('Invalid signature');
  }
  let claims;
  try {
    const parsedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsedHeader.alg !== 'HS256' || parsedHeader.typ !== 'JWT') throw new Error('invalid header');
  } catch {
    throw unauthorized('Malformed token');
  }
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(claims.exp) || claims.exp <= now) throw unauthorized('Token expired or missing expiry');
  if (claims.iss !== 'onstream-api' || claims.aud !== 'onstream-client') throw unauthorized('Invalid token audience');
  if (typeof claims.sub !== 'string' || !Array.isArray(claims.scopes)) throw unauthorized('Invalid token claims');
  return claims;
}

export function authMiddleware(requiredScopes = []) {
  const required = Array.isArray(requiredScopes) ? requiredScopes : [requiredScopes];
  return (req, res, next) => {
    if (!hasUsableAuthSecret()) {
      if (!hosted) return next();
      return next(authSecretError());
    }
    try {
      req.auth = verifyToken(req.headers.authorization);
      if (required.some((scope) => !req.auth.scopes.includes(scope))) {
        throw forbidden('Token does not grant the required permission');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
