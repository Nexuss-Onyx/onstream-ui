import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  CLIENT_INFO_KEYS,
  decodeClientInformationHeader,
  resolveClientInformation,
} from '../src/providers/client-info.js';

const EXPECTED_KEYS = [
  'package_name', 'version_name', 'version_code', 'os', 'os_version', 'install_ch',
  'device_id', 'install_store', 'gaid', 'brand', 'model', 'system_language', 'net',
  'region', 'timezone', 'sp_code', 'X-Child-UID', 'X-Client-Build', 'X-Content-Mode',
  'X-Family-Mode', 'X-Idle-Data', 'X-PM-Active', 'X-PM-Level', 'X-Play-Mode',
];

function profile(overrides = {}) {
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

function header(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

test('Android profile validation strips request-only SDK and produces a canonical profile hash', () => {
  assert.deepEqual(CLIENT_INFO_KEYS, EXPECTED_KEYS);
  const input = profile();
  const resolved = resolveClientInformation(input);
  assert.equal(resolved.source, 'validated-android-request');
  assert.equal(resolved.synthetic, false);
  assert.equal(resolved.androidSdk, 25);
  assert.deepEqual(Object.keys(resolved.profile), EXPECTED_KEYS.slice(0, 16));
  assert.equal(resolved.profile.package_name, 'com.community.newroom');
  assert.equal(resolved.profile.version_name, 'os.3.0.15.5000.03');
  assert.equal(resolved.profile.version_code, 50050003);
  assert.equal(resolved.profile.os_version, '7.1.2');
  assert.equal(Object.hasOwn(resolved.profile, 'android_sdk'), false);
  assert.equal(resolved.json, JSON.stringify(resolved.profile));
  assert.equal(resolved.profileHash, crypto.createHash('sha256').update(resolved.json).digest('hex'));

  const decoded = decodeClientInformationHeader(header(input));
  assert.deepEqual(decoded, resolved);
});

test('profile validator rejects missing, malformed, synthetic, and unexpected device values', () => {
  assert.equal(resolveClientInformation(null), null);
  assert.equal(resolveClientInformation({ ...profile(), unknown: 'value' }), null);
  assert.equal(resolveClientInformation(profile({ android_sdk: 23 })), null);
  assert.equal(resolveClientInformation(profile({ android_sdk: 101 })), null);
  assert.equal(resolveClientInformation(profile({ version_code: 1 })), null);
  assert.equal(resolveClientInformation(profile({ package_name: 'other.app' })), null);
  assert.equal(resolveClientInformation(profile({ install_store: 'gp' })), null);
  assert.equal(resolveClientInformation(profile({ device_id: 'unknown' })), null);
  assert.equal(resolveClientInformation(profile({ gaid: 'not-a-gaid' })), null);
  assert.equal(resolveClientInformation(profile({ os_version: 'unknown' })), null);
  assert.equal(resolveClientInformation(profile({ brand: 'generic' })), null);
  assert.equal(resolveClientInformation(profile({ model: 'generic_x86' })), null);
  assert.equal(resolveClientInformation(profile({ system_language: 'und' })), null);
  assert.equal(resolveClientInformation(profile({ timezone: 'Invalid/Zone' })), null);
  assert.equal(resolveClientInformation(profile({ net: 'fake-network' })), null);
  assert.equal(decodeClientInformationHeader('bad+base64/'), null);
  assert.equal(decodeClientInformationHeader(header({ ...profile(), unknown: true })), null);
});

test('profile serializer escapes non-ASCII header characters without changing their values', () => {
  const resolved = resolveClientInformation(profile({ brand: 'Écran', model: 'Pixel 一', system_language: 'fr-FR' }));
  assert.equal(resolved.profile.brand, 'Écran');
  assert.equal(JSON.parse(resolved.json).model, 'Pixel 一');
  assert.ok(resolved.json.includes('\\u00c9cran'));
  assert.ok(resolved.json.includes('\\u4e00'));
  assert.equal(resolved.json.includes('Écran'), false);
  assert.equal(resolved.json.includes('一'), false);
});
