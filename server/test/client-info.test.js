import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLIENT_INFO_KEYS,
  buildSyntheticClientInformation,
  resolveClientInformation,
} from '../src/providers/client-info.js';

const EXPECTED_KEYS = [
  'package_name', 'version_name', 'version_code', 'os', 'os_version', 'install_ch',
  'device_id', 'install_store', 'gaid', 'brand', 'model', 'system_language', 'net',
  'region', 'timezone', 'sp_code', 'X-Child-UID', 'X-Client-Build', 'X-Content-Mode',
  'X-Family-Mode', 'X-Idle-Data', 'X-PM-Active', 'X-PM-Level', 'X-Play-Mode',
];

test('synthetic client-info follows the APK serialized key order and OnStream app constants', () => {
  assert.deepEqual(CLIENT_INFO_KEYS, EXPECTED_KEYS);
  const profile = buildSyntheticClientInformation();
  assert.deepEqual(Object.keys(profile), [
    'package_name', 'version_name', 'version_code', 'os', 'os_version', 'install_ch',
    'device_id', 'install_store', 'gaid', 'brand', 'model', 'system_language', 'net',
    'region', 'timezone', 'sp_code',
  ]);
  assert.equal(profile.package_name, 'com.community.newroom');
  assert.equal(profile.version_name, 'os.3.0.15.5000.03');
  assert.equal(profile.version_code, 50050003);
  assert.equal(profile.os, 'android');
  assert.equal(profile.install_ch, 'ps');
  assert.equal(profile.install_store, 'gp');
  assert.equal(profile.os_version, 'unknown');
  assert.equal(profile.brand, 'unknown');
  assert.equal(profile.model, 'unknown');
  assert.equal(profile.system_language, 'und');
  assert.equal(profile.net, 'NETWORK_UNKNOWN');
  assert.equal(profile.region, '');
  assert.equal(profile.timezone, 'UTC');
  assert.equal(profile.sp_code, '');
  assert.match(profile.device_id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.match(profile.gaid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(profile.device_id, profile.gaid);
});

test('default profile makes a new device_id per request while retaining process-local synthetic gaid', () => {
  const first = resolveClientInformation('');
  const second = resolveClientInformation('');
  assert.equal(first.source, 'apk-source-synthetic');
  assert.equal(first.synthetic, true);
  assert.notEqual(first.profile.device_id, second.profile.device_id);
  assert.equal(first.profile.gaid, second.profile.gaid);
  assert.equal(first.json, JSON.stringify(first.profile));
});

test('a server override must be a valid APK DTO and is normalized to known serialized fields', () => {
  const synthetic = buildSyntheticClientInformation({ deviceId: 'server-device-id', gaid: 'server-gaid' });
  const overridden = resolveClientInformation(JSON.stringify({
    ...synthetic,
    'X-Play-Mode': '2',
    unexpected: 'rejected',
  }));
  assert.equal(overridden, null);

  const valid = resolveClientInformation(JSON.stringify({ ...synthetic, 'X-Play-Mode': '2' }));
  assert.equal(valid.source, 'server-override');
  assert.equal(valid.synthetic, false);
  assert.deepEqual(valid.profile, { ...synthetic, 'X-Play-Mode': '2' });
  assert.equal(valid.json, JSON.stringify(valid.profile));
  assert.equal(resolveClientInformation('{invalid'), null);
  assert.equal(resolveClientInformation('x'.repeat(2049)), null);
});

test('client-info serializer escapes non-ASCII code units like the APK header factory', () => {
  const profile = {
    ...buildSyntheticClientInformation({ deviceId: 'device', gaid: 'gaid' }),
    region: '中国',
    brand: 'Écran',
  };
  const result = resolveClientInformation(JSON.stringify(profile));
  assert.equal(result.profile.region, '中国');
  assert.equal(JSON.parse(result.json).brand, 'Écran');
  assert.ok(result.json.includes('\\u4e2d\\u56fd'));
  assert.ok(result.json.includes('\\u00c9cran'));
  assert.equal(result.json.includes('中国'), false);
  assert.equal(result.json.includes('Écran'), false);
});
