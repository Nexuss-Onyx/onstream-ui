import crypto from 'node:crypto';

export const CLIENT_INFO_KEYS = [
  'package_name',
  'version_name',
  'version_code',
  'os',
  'os_version',
  'install_ch',
  'device_id',
  'install_store',
  'gaid',
  'brand',
  'model',
  'system_language',
  'net',
  'region',
  'timezone',
  'sp_code',
  'X-Child-UID',
  'X-Client-Build',
  'X-Content-Mode',
  'X-Family-Mode',
  'X-Idle-Data',
  'X-PM-Active',
  'X-PM-Level',
  'X-Play-Mode',
];

const REQUIRED_STRING_KEYS = [
  'package_name', 'version_name', 'os', 'os_version', 'device_id',
  'install_store', 'gaid', 'brand', 'model', 'system_language',
  'net', 'region', 'timezone', 'sp_code',
];
const OPTIONAL_STRING_KEYS = CLIENT_INFO_KEYS.filter((key) => ![
  ...REQUIRED_STRING_KEYS,
  'version_code',
].includes(key));

// The APK stores its advertising/device identifier locally. This is a separate,
// synthetic backend identifier and is stable only for the lifetime of this process.
const syntheticGaid = crypto.randomUUID();

export function buildSyntheticClientInformation({
  deviceId = crypto.randomUUID(),
  gaid = syntheticGaid,
} = {}) {
  return {
    package_name: 'com.community.newroom',
    version_name: 'os.3.0.15.5000.03',
    version_code: 50050003,
    os: 'android',
    os_version: 'unknown',
    install_ch: 'ps',
    device_id: deviceId,
    install_store: 'gp',
    gaid,
    brand: 'unknown',
    model: 'unknown',
    system_language: 'und',
    net: 'NETWORK_UNKNOWN',
    region: '',
    timezone: 'UTC',
    sp_code: '',
  };
}

function normalizeClientInformationProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  if (Object.keys(profile).some((key) => !CLIENT_INFO_KEYS.includes(key))) return null;

  for (const key of REQUIRED_STRING_KEYS) {
    if (typeof profile[key] !== 'string') return null;
  }
  if (!Number.isInteger(profile.version_code)) return null;
  if (Object.hasOwn(profile, 'install_ch') && profile.install_ch !== null && typeof profile.install_ch !== 'string') return null;
  for (const key of OPTIONAL_STRING_KEYS) {
    if (Object.hasOwn(profile, key) && profile[key] !== null && typeof profile[key] !== 'string') return null;
  }

  const normalized = {};
  for (const key of CLIENT_INFO_KEYS) {
    if (!Object.hasOwn(profile, key) || profile[key] === null) continue;
    normalized[key] = profile[key];
  }
  return normalized;
}

function stringifyClientInformation(profile) {
  return JSON.stringify(profile).replace(/[\u007f-\uffff]/g, (character) => (
    `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
  ));
}

export function resolveClientInformation(overrideJson = '') {
  if (typeof overrideJson === 'string' && overrideJson.trim()) {
    if (overrideJson.length > 2048) return null;
    let parsed;
    try {
      parsed = JSON.parse(overrideJson);
    } catch {
      return null;
    }
    const profile = normalizeClientInformationProfile(parsed);
    if (!profile) return null;
    return {
      json: stringifyClientInformation(profile),
      profile,
      source: 'server-override',
      synthetic: false,
    };
  }

  const profile = buildSyntheticClientInformation();
  return {
    json: stringifyClientInformation(profile),
    profile,
    source: 'apk-source-synthetic',
    synthetic: true,
  };
}
