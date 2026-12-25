import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

process.env.NODE_ENV = 'test';
process.env.AUTH_SECRET = 'onstream-google-test-secret-32-characters-minimum';
process.env.GOOGLE_CLIENT_ID = 'onstream-test.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
process.env.GOOGLE_REDIRECT_URI = 'https://onstream-ui.vercel.app/api/auth/google/callback';
process.env.ONSTREAM_GOOGLE_ALLOWED_EMAIL = 'tadi0781@gmail.com';

const { config } = await import('../src/config.js');
const {
  completeGoogleCallback,
  createGoogleAuthorizationUrl,
  exchangeGoogleHandoff,
  googleAuthReady,
} = await import('../src/auth/google.js');
const { verifyToken } = await import('../src/auth/jwt.js');

function randomVerifier() {
  return crypto.randomBytes(32).toString('base64url');
}

function challenge(value) {
  return crypto.createHash('sha256').update(value).digest('base64url');
}

function beginFlow() {
  const codeVerifier = randomVerifier();
  const handoffVerifier = randomVerifier();
  const { authorizationUrl } = createGoogleAuthorizationUrl({
    codeVerifier,
    handoffChallenge: challenge(handoffVerifier),
  });
  return { authorizationUrl, codeVerifier, handoffVerifier };
}

test('Google authorization URL uses exact redirect, OIDC, S256 PKCE, and opaque encrypted state', () => {
  const flow = beginFlow();
  const url = new URL(flow.authorizationUrl);
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('client_id'), process.env.GOOGLE_CLIENT_ID);
  assert.equal(url.searchParams.get('redirect_uri'), process.env.GOOGLE_REDIRECT_URI);
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.deepEqual(url.searchParams.get('scope').split(' '), ['openid', 'email', 'profile']);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('code_challenge'), challenge(flow.codeVerifier));
  assert.equal(url.searchParams.get('prompt'), 'select_account');
  assert.ok(url.searchParams.get('nonce'));
  assert.ok(url.searchParams.get('state'));
  assert.equal(flow.authorizationUrl.includes(flow.codeVerifier), false);
  assert.equal(flow.authorizationUrl.includes(flow.handoffVerifier), false);
});

test('Google callback verifies nonce and the exact allowlisted email before issuing a verifier-bound handoff', async () => {
  const flow = beginFlow();
  const url = new URL(flow.authorizationUrl);
  const originalGetToken = OAuth2Client.prototype.getToken;
  const originalVerifyIdToken = OAuth2Client.prototype.verifyIdToken;
  let exchangeOptions;
  try {
    OAuth2Client.prototype.getToken = async function getToken(options) {
      exchangeOptions = options;
      return { tokens: { id_token: 'test-id-token' } };
    };
    OAuth2Client.prototype.verifyIdToken = async function verifyIdToken(options) {
      assert.equal(options.idToken, 'test-id-token');
      assert.equal(options.audience, process.env.GOOGLE_CLIENT_ID);
      return { getPayload: () => ({
        sub: 'google-subject-1',
        email: 'Tadi0781@gmail.com',
        email_verified: true,
        nonce: url.searchParams.get('nonce'),
      }) };
    };

    const result = await completeGoogleCallback({ code: 'one-time-google-code', state: url.searchParams.get('state') });
    assert.ok(result.handoff);
    assert.equal(exchangeOptions.code, 'one-time-google-code');
    assert.equal(exchangeOptions.codeVerifier, flow.codeVerifier);
    assert.equal(exchangeOptions.redirect_uri, process.env.GOOGLE_REDIRECT_URI);

    const exchanged = exchangeGoogleHandoff({ handoff: result.handoff, handoffVerifier: flow.handoffVerifier });
    assert.equal(exchanged.token_type, 'Bearer');
    assert.equal(exchanged.expires_in, 900);
    assert.equal(exchanged.user.email, 'tadi0781@gmail.com');
    const claims = verifyToken(exchanged.access_token);
    assert.equal(claims.sub, 'google-subject-1');
    assert.equal(claims.auth_provider, 'google');
    assert.equal(claims.email_verified, true);
    assert.deepEqual(claims.scopes, ['catalog:read', 'playback:resolve', 'playback:read', 'media:proxy']);
    assert.throws(() => exchangeGoogleHandoff({ handoff: result.handoff, handoffVerifier: randomVerifier() }));
  } finally {
    OAuth2Client.prototype.getToken = originalGetToken;
    OAuth2Client.prototype.verifyIdToken = originalVerifyIdToken;
  }
});

test('Google callback rejects a different account, an unverified email, or a mismatched nonce', async () => {
  const flow = beginFlow();
  const url = new URL(flow.authorizationUrl);
  const originalGetToken = OAuth2Client.prototype.getToken;
  const originalVerifyIdToken = OAuth2Client.prototype.verifyIdToken;
  let identity = {
    sub: 'google-subject-2',
    email: 'another-account@example.com',
    email_verified: true,
    nonce: url.searchParams.get('nonce'),
  };
  try {
    OAuth2Client.prototype.getToken = async () => ({ tokens: { id_token: 'test-id-token' } });
    OAuth2Client.prototype.verifyIdToken = async () => ({ getPayload: () => identity });
    const state = url.searchParams.get('state');
    assert.deepEqual(await completeGoogleCallback({ code: 'code', state }), { error: 'not_authorized' });
    identity = { ...identity, email: 'tadi0781@gmail.com', email_verified: false };
    assert.deepEqual(await completeGoogleCallback({ code: 'code', state }), { error: 'not_authorized' });
    identity = { ...identity, email_verified: true, nonce: 'wrong-nonce' };
    assert.deepEqual(await completeGoogleCallback({ code: 'code', state }), { error: 'not_authorized' });
    await assert.rejects(completeGoogleCallback({ code: 'code', state: `${state}.tampered` }));
  } finally {
    OAuth2Client.prototype.getToken = originalGetToken;
    OAuth2Client.prototype.verifyIdToken = originalVerifyIdToken;
  }
});

test('Google OAuth readiness accepts exactly one valid allowlist email and rejects a list', () => {
  assert.equal(googleAuthReady(), true);
  const previous = config.googleOAuth.allowedEmail;
  try {
    config.googleOAuth.allowedEmail = 'tadi0781@gmail.com,other@example.com';
    assert.equal(googleAuthReady(), false);
    assert.throws(() => createGoogleAuthorizationUrl({ codeVerifier: randomVerifier(), handoffChallenge: challenge(randomVerifier()) }));
  } finally {
    config.googleOAuth.allowedEmail = previous;
  }
});
