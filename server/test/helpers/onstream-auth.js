import { Buffer } from 'node:buffer';

export function validAndroidProfile(overrides = {}) {
  return {
    package_name: 'com.community.newroom',
    version_name: 'os.3.0.15.5000.03',
    version_code: 50050003,
    os: 'android',
    os_version: '7.1.2',
    install_ch: 'ps',
    device_id: 'A'.repeat(32),
    install_store: 'ps',
    gaid: '',
    brand: 'Google',
    model: 'Pixel 2',
    system_language: 'en-US',
    net: 'NETWORK_UNKNOWN',
    region: 'US',
    timezone: 'UTC',
    sp_code: '',
    android_sdk: 25,
    ...overrides,
  };
}

export function clientProfileHeader(overrides = {}) {
  const profile = validAndroidProfile(overrides);
  return Buffer.from(JSON.stringify(profile)).toString('base64url');
}

export async function issueTestGoogleToken({
  email = 'tadi0781@gmail.com',
  sub = 'test-google-subject',
  scopes = ['catalog:read', 'playback:resolve', 'playback:read', 'media:proxy'],
  authProvider = 'google',
  emailVerified = true,
  ttlSeconds = 900,
} = {}) {
  const { issueToken } = await import('../../src/auth/jwt.js');
  return issueToken({
    sub,
    email,
    email_verified: emailVerified,
    auth_provider: authProvider,
    scopes,
  }, ttlSeconds);
}

export function requestHeaders({ token, profile = {}, extra = {} } = {}) {
  return {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    'x-onstream-client-profile': clientProfileHeader(profile),
    ...extra,
  };
}
