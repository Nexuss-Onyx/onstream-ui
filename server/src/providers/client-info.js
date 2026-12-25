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

const REQUEST_PROFILE_KEYS = new Set([...CLIENT_INFO_KEYS, 'android_sdk']);
const REQUIRED_STRING_KEYS = [
  'package_name', 'version_name', 'os', 'os_version', 'device_id',
  'install_store', 'gaid', 'brand', 'model', 'system_language',
  'net', 'region', 'timezone', 'sp_code',
];
const OPTIONAL_STRING_KEYS = CLIENT_INFO_KEYS.filter((key) => ![
  ...REQUIRED_STRING_KEYS,
  'version_code',
].includes(key));
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasValue = (value, max) => typeof value === 'string' && value.length <= max;

function normalizeClientInformationProfile(input) {
  if (!isPlainObject(input) || Object.keys(input).some((key) => !REQUEST_PROFILE_KEYS.has(key))) return null;
  const sdk = Number(input.android_sdk);
  if (!Number.isInteger(sdk) || sdk < 24 || sdk > 100) return null;
  if (input.version_code !== 50050003) return null;
  if (input.package_name !== 'com.community.newroom'
    || input.version_name !== 'os.3.0.15.5000.03'
    || input.os !== 'android'
    || input.install_ch !== 'ps'
    || input.install_store !== 'ps') return null;

  for (const key of REQUIRED_STRING_KEYS) {
    if (typeof input[key] !== 'string') return null;
  }
  for (const key of OPTIONAL_STRING_KEYS) {
    if (Object.hasOwn(input, key) && input[key] !== null && typeof input[key] !== 'string') return null;
  }
  if (!hasValue(input.device_id, 64) || !/^[A-Za-z0-9_-]{32,64}$/.test(input.device_id)) return null;
  if (input.gaid !== '' && !/^[0-9a-f-]{36}$/i.test(input.gaid)) return null;
  if (!hasValue(input.os_version, 32) || !/^\d{1,3}(?:\.\d{1,3}){0,3}$/.test(input.os_version) || /unknown/i.test(input.os_version)) return null;
  if (!hasValue(input.brand, 64) || !input.brand.trim() || /^(unknown|generic|generic_x86)$/i.test(input.brand.trim())) return null;
  if (!hasValue(input.model, 128) || !input.model.trim() || /^(unknown|generic|generic_x86)$/i.test(input.model.trim())) return null;
  if (!hasValue(input.system_language, 40) || input.system_language.toLowerCase() === 'und'
    || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(input.system_language)) return null;
  if (!['NETWORK_UNKNOWN', 'WIFI', 'MOBILE', 'ETHERNET', 'OTHER'].includes(input.net)) return null;
  if (!hasValue(input.region, 16) || (input.region !== '' && !/^[A-Z]{2}$/.test(input.region))) return null;
  if (!hasValue(input.timezone, 80)) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: input.timezone }).format(0); }
  catch { return null; }
  if (!hasValue(input.sp_code, 64)) return null;

  const profile = {};
  for (const key of CLIENT_INFO_KEYS) {
    if (!Object.hasOwn(input, key) || input[key] === null) continue;
    profile[key] = input[key];
  }
  return { profile, androidSdk: sdk };
}

function stringifyClientInformation(profile) {
  return JSON.stringify(profile).replace(/[\u007f-\uffff]/g, (character) => (
    `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
  ));
}

export function resolveClientInformation(input) {
  const normalized = normalizeClientInformationProfile(input);
  if (!normalized) return null;
  const json = stringifyClientInformation(normalized.profile);
  return {
    json,
    profile: normalized.profile,
    androidSdk: normalized.androidSdk,
    profileHash: crypto.createHash('sha256').update(json).digest('hex'),
    source: 'validated-android-request',
    synthetic: false,
  };
}

export function decodeClientInformationHeader(value = '') {
  if (typeof value !== 'string' || value.length < 8 || value.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.toString('base64url') !== value) return null;
    const input = JSON.parse(bytes.toString('utf8'));
    return resolveClientInformation(input);
  } catch {
    return null;
  }
}
