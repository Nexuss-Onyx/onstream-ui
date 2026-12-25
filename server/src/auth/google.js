import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { config } from '../config.js';
import { authNotConfigured, badRequest, unauthorized } from '../errors.js';
import { issueHandoffToken, issueToken, verifyHandoffToken } from './jwt.js';

const CALLBACK_PATH = '/api/auth/google/callback';
const HANDOFF_TTL_SECONDS = 120;
const ACCESS_TTL_SECONDS = 900;
const VALID_EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const VALID_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const VALID_CHALLENGE = /^[A-Za-z0-9_-]{43,128}$/;
const MIN_AUTH_SECRET_LENGTH = 32;

function authConfig() {
  const google = config.googleOAuth;
  if (config.authSecret.length < MIN_AUTH_SECRET_LENGTH) {
    throw authNotConfigured('AUTH_SECRET must be at least 32 characters for Google sign-in');
  }
  if (!google.clientId || !google.clientSecret || !google.redirectUri || !google.allowedEmail) {
    throw authNotConfigured('Google sign-in requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, and ONSTREAM_GOOGLE_ALLOWED_EMAIL');
  }
  if (!VALID_EMAIL.test(google.allowedEmail) || google.allowedEmail.includes(',')) {
    throw authNotConfigured('ONSTREAM_GOOGLE_ALLOWED_EMAIL must contain exactly one email address');
  }
  let redirect;
  try { redirect = new URL(google.redirectUri); }
  catch { throw authNotConfigured('GOOGLE_REDIRECT_URI must be a valid HTTPS callback URL'); }
  if (redirect.protocol !== 'https:' || redirect.pathname !== CALLBACK_PATH
    || redirect.username || redirect.password || redirect.search || redirect.hash) {
    throw authNotConfigured(`GOOGLE_REDIRECT_URI must be an HTTPS URL ending in ${CALLBACK_PATH}`);
  }
  return { ...google, allowedEmail: google.allowedEmail.toLowerCase(), redirectUri: redirect.href };
}

export function googleAuthReady() {
  try { authConfig(); return true; }
  catch { return false; }
}

function oauthClient(settings) {
  return new OAuth2Client(settings.clientId, settings.clientSecret, settings.redirectUri);
}

function stateKey(secret) {
  return crypto.createHash('sha256').update('onstream-google-oauth-state-v1\0').update(secret).digest();
}

function encryptState(payload) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', stateKey(config.authSecret), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptState(value) {
  if (typeof value !== 'string' || value.length > 4096) throw badRequest('Google sign-in state is invalid or expired');
  const [version, ivText, tagText, encryptedText, extra] = value.split('.');
  if (version !== 'v1' || !ivText || !tagText || !encryptedText || extra !== undefined) {
    throw badRequest('Google sign-in state is invalid or expired');
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', stateKey(config.authSecret), Buffer.from(ivText, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64url')), decipher.final()]);
    const state = JSON.parse(decrypted.toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (state.version !== 1 || !Number.isInteger(state.exp) || state.exp <= now
      || !Number.isInteger(state.iat) || state.iat > now + 60 || state.exp - state.iat > 300
      || !VALID_VERIFIER.test(state.codeVerifier || '')
      || !VALID_CHALLENGE.test(state.handoffChallenge || '')
      || !VALID_CHALLENGE.test(state.nonce || '')) {
      throw new Error('state claims invalid');
    }
    const expectedChallenge = crypto.createHash('sha256').update(state.codeVerifier).digest('base64url');
    if (expectedChallenge !== state.codeChallenge) throw new Error('PKCE challenge mismatch');
    return state;
  } catch {
    throw badRequest('Google sign-in state is invalid or expired');
  }
}

export function createGoogleAuthorizationUrl({ codeVerifier, handoffChallenge } = {}) {
  const settings = authConfig();
  if (typeof codeVerifier !== 'string' || !VALID_VERIFIER.test(codeVerifier)) {
    throw badRequest('A valid PKCE code verifier is required');
  }
  if (typeof handoffChallenge !== 'string' || !VALID_CHALLENGE.test(handoffChallenge)) {
    throw badRequest('A valid app handoff challenge is required');
  }
  const now = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const encryptedState = encryptState({
    version: 1,
    iat: now,
    exp: now + 300,
    stateId: crypto.randomBytes(24).toString('base64url'),
    codeVerifier,
    codeChallenge,
    handoffChallenge,
    nonce,
  });
  const authorizationUrl = oauthClient(settings).generateAuthUrl({
    response_type: 'code',
    redirect_uri: settings.redirectUri,
    scope: ['openid', 'email', 'profile'],
    state: encryptedState,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'online',
    include_granted_scopes: true,
    prompt: 'select_account',
  });
  return { authorizationUrl };
}

export async function completeGoogleCallback({ code, state: stateValue } = {}) {
  const settings = authConfig();
  if (typeof code !== 'string' || !code || code.length > 4096) throw badRequest('Google authorization code is missing');
  const state = decryptState(stateValue);
  let tokens;
  try {
    ({ tokens } = await oauthClient(settings).getToken({
      code,
      codeVerifier: state.codeVerifier,
      redirect_uri: settings.redirectUri,
    }));
  } catch {
    throw unauthorized('Google sign-in could not be verified');
  }
  if (!tokens?.id_token) throw unauthorized('Google did not return a verified identity token');
  let identity;
  try {
    const ticket = await oauthClient(settings).verifyIdToken({ idToken: tokens.id_token, audience: settings.clientId });
    identity = ticket.getPayload();
  } catch {
    throw unauthorized('Google identity token could not be verified');
  }
  if (!identity || typeof identity.sub !== 'string' || !identity.sub
    || identity.email_verified !== true || typeof identity.email !== 'string'
    || identity.email.trim().toLowerCase() !== settings.allowedEmail
    || identity.nonce !== state.nonce) {
    return { error: 'not_authorized' };
  }
  const handoff = issueHandoffToken({
    sub: identity.sub,
    email: settings.allowedEmail,
    email_verified: true,
    handoff_challenge: state.handoffChallenge,
    jti: crypto.randomBytes(18).toString('base64url'),
  }, HANDOFF_TTL_SECONDS);
  return { handoff };
}

function sameString(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function exchangeGoogleHandoff({ handoff, handoffVerifier } = {}) {
  const settings = authConfig();
  if (typeof handoffVerifier !== 'string' || !VALID_VERIFIER.test(handoffVerifier)) {
    throw badRequest('The app handoff verifier is invalid');
  }
  const claims = verifyHandoffToken(handoff);
  const challenge = crypto.createHash('sha256').update(handoffVerifier).digest('base64url');
  if (!sameString(challenge, claims.handoff_challenge)
    || claims.email !== settings.allowedEmail
    || claims.email_verified !== true
    || typeof claims.sub !== 'string' || !claims.sub) {
    throw unauthorized('Google sign-in handoff is invalid or expired');
  }
  const accessToken = issueToken({
    sub: claims.sub,
    email: claims.email,
    email_verified: true,
    auth_provider: 'google',
    scopes: ['catalog:read', 'playback:resolve', 'playback:read', 'media:proxy'],
  }, ACCESS_TTL_SECONDS);
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_SECONDS,
    user: { email: claims.email },
  };
}

export function googleCallbackRedirect({ handoff = '', error = '' } = {}) {
  const link = new URL('onstream://auth/callback');
  if (handoff) link.searchParams.set('handoff', handoff);
  if (error) link.searchParams.set('error', error);
  return link.href;
}
