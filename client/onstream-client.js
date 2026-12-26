import { getCurrent as getCurrentDeepLinks, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';

const startup = document.querySelector('#startup');
const app = document.querySelector('#application');
const loadingState = document.querySelector('#loading-state');
const errorState = document.querySelector('#error-state');
const pageContent = document.querySelector('#page-content');
const toast = document.querySelector('#toast');
const config = window.__ONSTREAM_CONFIG__ || { backendOrigin: '' };
const isTestBuild = config.testBuild === true;
const nativeInvoke = window.__TAURI__?.core?.invoke;
const isNative = typeof nativeInvoke === 'function';
const isTauriShell = isNative || window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost';
const SESSION_KEY = 'onstream.google.session.v1';
const HANDOFF_VERIFIER_KEY = 'onstream.google.handoff-verifier.v1';

const state = {
  bootstrap: null,
  activePage: 'home',
  searchQuery: '',
  searchResults: null,
  searchError: null,
  detail: null,
  detailError: null,
  playback: null,
  playbackError: null,
  selectedStream: null,
  selectedId: '',
  selectedType: 'movie',
  selectedTitle: '',
  loading: false,
  accessToken: '',
  tokenExpiresAt: 0,
  userEmail: '',
  androidRuntime: null,
  appScopedDeviceId: '',
  googleBusy: false,
};

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const backendOrigin = () => String(config.backendOrigin || (isNative ? '' : window.location.origin)).replace(/\/$/, '');
const apiEndpoint = path => `${backendOrigin() || '(missing backend origin)'}${path}`;

function withTestModeMarker(path) {
  if (!isTestBuild) return path;
  const url = new URL(path, 'https://onstream.test');
  url.searchParams.set('onstream_test_mode', '1');
  return `${url.pathname}${url.search}`;
}

class ApiError extends Error {
  constructor(message, status = 0, endpoint = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.endpoint = endpoint;
  }
}

function showStartup() {
  startup.hidden = false;
  app.hidden = true;
  loadingState.hidden = false;
  errorState.hidden = true;
}

function showFailure({ phase = 'backend-bootstrap', endpoint = apiEndpoint('/api/bootstrap'), status = 0, detail = '' } = {}) {
  app.hidden = true;
  startup.hidden = false;
  loadingState.hidden = true;
  errorState.hidden = false;
  document.querySelector('#error-phase').textContent = phase;
  document.querySelector('#error-endpoint').textContent = endpoint;
  document.querySelector('#error-status').textContent = status ? String(status) : 'Not received';
  document.querySelector('#error-reason').textContent = detail || 'The backend did not complete its readiness check.';
}

function showToast(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.hidden = true; }, 5000);
}

function parseApiError(body, status) {
  const error = body?.error;
  const message = error?.message || body?.message || `Backend returned HTTP ${status}.`;
  const correlationId = error?.code === 'UPSTREAM_ERROR' ? error?.details?.correlationId : null;
  return typeof correlationId === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(correlationId)
    ? `${message} (ref: ${correlationId})`
    : message;
}

function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(value) {
  const base64 = String(value).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function randomBase64Url(size = 32) {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return encodeBase64Url(bytes);
}

async function sha256Base64Url(value) {
  const bytes = new TextEncoder().encode(value);
  return encodeBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

function readStoredSession() {
  if (isTestBuild) return;
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!saved || typeof saved.accessToken !== 'string' || !Number.isFinite(saved.expiresAt)) return;
    if (saved.expiresAt <= Date.now() + 5000) {
      localStorage.removeItem(SESSION_KEY);
      return;
    }
    state.accessToken = saved.accessToken;
    state.tokenExpiresAt = saved.expiresAt;
    state.userEmail = typeof saved.email === 'string' ? saved.email : '';
  } catch {
    localStorage.removeItem(SESSION_KEY);
  }
}

function saveSession({ accessToken, expiresIn, email }) {
  const expiresAt = Date.now() + Math.max(60, Number(expiresIn) || 900) * 1000;
  state.accessToken = accessToken;
  state.tokenExpiresAt = expiresAt;
  state.userEmail = email || '';
  localStorage.setItem(SESSION_KEY, JSON.stringify({ accessToken, expiresAt, email: state.userEmail }));
}

function clearSession() {
  state.accessToken = '';
  state.tokenExpiresAt = 0;
  state.userEmail = '';
  localStorage.removeItem(SESSION_KEY);
}

function ensureAppScopedDeviceId() {
  if (state.appScopedDeviceId) return state.appScopedDeviceId;
  try {
    const existing = localStorage.getItem('onstream.android-install-id.v1');
    if (existing && /^[A-Za-z0-9_-]{32,64}$/.test(existing)) {
      state.appScopedDeviceId = existing;
      return existing;
    }
  } catch { /* continue with a fresh install-scoped identifier */ }
  state.appScopedDeviceId = randomBase64Url(24);
  try { localStorage.setItem('onstream.android-install-id.v1', state.appScopedDeviceId); } catch { /* the request remains usable without persistence */ }
  return state.appScopedDeviceId;
}

async function getAndroidRuntime() {
  if (!isNative) throw new ApiError('Google sign-in and the signed catalog are available in the Android app.', 0, apiEndpoint('/api/auth/google/start'));
  if (state.androidRuntime) return state.androidRuntime;
  let raw;
  try {
    raw = await nativeInvoke('plugin:onstream-profile|get_runtime_profile');
  } catch (error) {
    throw new ApiError(`Android profile could not be read: ${String(error?.message || error)}`, 0, 'Tauri native profile plugin');
  }
  const manufacturer = String(raw?.manufacturer || '').trim();
  const model = String(raw?.model || '').trim();
  const osVersion = String(raw?.osVersion || '').trim();
  const sdkInt = Number(raw?.sdkInt);
  if (!manufacturer || !model || !osVersion || !Number.isInteger(sdkInt) || sdkInt < 24 || /^(unknown|generic|generic_x86)$/i.test(manufacturer) || /^(unknown|generic|generic_x86)$/i.test(model)) {
    throw new ApiError('The Android device profile is incomplete or the installed app cannot run on this Android version.', 0, 'Tauri native profile plugin');
  }
  if (manufacturer.length > 64 || model.length > 128 || osVersion.length > 32) {
    throw new ApiError('The Android device profile contains an unsupported value length.', 0, 'Tauri native profile plugin');
  }
  state.androidRuntime = { manufacturer, model, osVersion, sdkInt };
  return state.androidRuntime;
}

async function getClientProfile() {
  const runtime = await getAndroidRuntime();
  const locale = String(navigator.language || 'en').trim();
  const localeParts = locale.split('-');
  const region = localeParts.length > 1 && /^[A-Za-z]{2}$/.test(localeParts[localeParts.length - 1])
    ? localeParts[localeParts.length - 1].toUpperCase()
    : '';
  let timezone = 'UTC';
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { /* use the UTC protocol fallback */ }
  return {
    package_name: 'com.community.newroom',
    version_name: 'os.3.0.15.5000.03',
    version_code: 50050003,
    os: 'android',
    os_version: runtime.osVersion,
    install_ch: 'ps',
    device_id: ensureAppScopedDeviceId(),
    install_store: 'ps',
    gaid: '',
    brand: runtime.manufacturer,
    model: runtime.model,
    system_language: locale,
    net: 'NETWORK_UNKNOWN',
    region,
    timezone,
    sp_code: '',
  };
}

function encodeProfileHeader(profile) {
  const bytes = new TextEncoder().encode(JSON.stringify(profile));
  return encodeBase64Url(bytes);
}

async function request(path, { method = 'GET', body, authorization, clientProfile } = {}) {
  if (!path.startsWith('/api/')) throw new ApiError('Requests must remain under /api/.', 0, apiEndpoint(path));
  const requestPath = withTestModeMarker(path);
  const endpoint = apiEndpoint(requestPath);
  if (isTauriShell && !isNative) throw new ApiError('The native Tauri backend bridge is unavailable in this app build.', 0, endpoint);
  if (isNative) {
    try {
      const response = await nativeInvoke('backend_request', {
        path: requestPath,
        method,
        body: body === undefined ? null : body,
        authorization: authorization || null,
        clientProfile: clientProfile || null,
      });
      const status = Number(response?.status || 0);
      const payload = response?.body;
      if (status < 200 || status >= 300) throw new ApiError(parseApiError(payload, status), status, response?.endpoint || endpoint);
      return payload;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(String(error?.message || 'Native backend request failed.'), 0, endpoint);
    }
  }

  if (!backendOrigin()) throw new ApiError('No API origin is configured for this browser build.', 0, endpoint);
  let response;
  try {
    response = await fetch(new URL(requestPath, `${backendOrigin()}/`).href, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(authorization ? { authorization } : {}),
        ...(clientProfile ? { 'x-onstream-client-profile': encodeProfileHeader(clientProfile) } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Could not reach the OnStream backend. Check the deployment origin and network connection.', 0, endpoint);
  }
  let payload;
  try {
    const text = await response.text();
    payload = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(`Backend returned a non-JSON response (HTTP ${response.status}).`, response.status, endpoint);
  }
  if (!response.ok) throw new ApiError(parseApiError(payload, response.status), response.status, endpoint);
  return payload;
}

async function authenticatedRequest(path, options = {}) {
  if (isTestBuild) {
    return request(path, { ...options, clientProfile: await getClientProfile() });
  }
  if (!state.accessToken || state.tokenExpiresAt <= Date.now() + 5000) {
    clearSession();
    throw new ApiError('Your sign-in has expired. Sign in with Google again to continue.', 401, apiEndpoint('/api/auth/verify'));
  }
  const clientProfile = await getClientProfile();
  try {
    return await request(path, {
      ...options,
      authorization: `Bearer ${state.accessToken}`,
      clientProfile,
    });
  } catch (error) {
    if (error.status === 401) clearSession();
    throw error;
  }
}

async function verifyStoredSession() {
  if (!state.accessToken) return false;
  try {
    const result = await request('/api/auth/verify', {
      authorization: `Bearer ${state.accessToken}`,
      clientProfile: await getClientProfile(),
    });
    state.userEmail = String(result?.claims?.email || state.userEmail || '');
    return Boolean(result?.valid);
  } catch {
    clearSession();
    return false;
  }
}

function safeHttpsUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function errorMessage(error) {
  return error?.status ? `${error.message} (HTTP ${error.status})` : String(error?.message || 'The request failed.');
}

function renderSearchForm(value = '') {
  return `<form id="search-form" class="search-form">
    <label class="visually-hidden" for="search-query">Search the live catalog</label>
    <input id="search-query" name="query" type="search" value="${escapeHtml(value)}" placeholder="Search movies and series" autocomplete="off" maxlength="120" required>
    <button class="primary-button search-button" type="submit">Search</button>
  </form>`;
}

function renderResultCard(item) {
  const poster = safeHttpsUrl(item.poster);
  const posterMarkup = poster ? `<img class="poster" src="${escapeHtml(poster)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
  const overview = item.overview ? `<p>${escapeHtml(item.overview)}</p>` : '';
  const release = item.releaseDate ? `<span>${escapeHtml(item.releaseDate)}</span>` : '';
  return `<article class="result-card">
    ${posterMarkup}
    <div class="result-copy">
      <h2>${escapeHtml(item.title || 'Title')}</h2>
      <div class="result-meta"><span>${escapeHtml(item.type || 'title')}</span>${release}</div>
      ${overview}
      <button class="inline-button" data-action="detail" data-id="${escapeHtml(item.id)}" data-type="${escapeHtml(item.type || 'movie')}" type="button">View details</button>
    </div>
  </article>`;
}

function renderGoogleSignInCard() {
  if (isTestBuild) {
    return `<section class="info-card warning-card"><h2>Test APK · sign-in skipped</h2><p>The temporary test marker enables live browse, search, title details and playback without a Google session. Android profile checks remain active; account and download-management routes stay protected.</p><button class="secondary-button" data-page="status" type="button">Check backend connection</button></section>`;
  }
  if (!isNative) {
    return `<section class="info-card warning-card"><h2>Android app sign-in required</h2><p>Google sign-in and the authenticated live catalog are available in the Android app.</p></section>`;
  }
  return `<section class="info-card signin-card">
    <div class="google-badge" aria-hidden="true">G</div>
    <h2>Sign in to OnStream</h2>
    <p>Continue with Google to access live search, title details, and playback.</p>
    <button class="primary-button" data-action="google-signin" type="button" ${state.googleBusy ? 'disabled' : ''}>${state.googleBusy ? 'Opening Google…' : 'Continue with Google'}</button>
    <p class="fine-print">Only the approved Google account can use this catalog.</p>
  </section>`;
}

function renderHome() {
  const signedIn = Boolean(state.accessToken);
  const heroLabel = isTestBuild ? 'ONSTREAM TEST APK' : 'ONSTREAM LIVE';
  const heroCopy = isTestBuild
    ? 'Use this temporary build to verify live browse, search, title details and playback without Google sign-in.'
    : 'Search live catalog results from the connected backend. Titles and artwork appear only when the upstream returns them.';
  const catalogTitle = isTestBuild ? 'Temporary live catalog test mode' : 'Live catalog only';
  const catalogCopy = isTestBuild
    ? 'The APK sends a test marker instead of a user session. Only user-facing catalog and playback routes accept it.'
    : 'No sample titles or artwork are inserted. Search results load from the configured upstream after sign-in.';
  return `<div class="hero"><p class="eyebrow">${heroLabel}</p><h1>Stories worth staying in for.</h1><p>${heroCopy}</p></div>
    ${isTestBuild
      ? `${renderGoogleSignInCard()}${renderSearchForm(state.searchQuery)}<button class="secondary-button" data-page="search" type="button">Open live search</button>`
      : signedIn
        ? `<section class="info-card success-card"><div class="status-line"><span class="status-dot"></span><strong>Google account connected</strong></div><p>${escapeHtml(state.userEmail || 'Signed-in account')}</p></section>${renderSearchForm(state.searchQuery)}<button class="secondary-button" data-page="search" type="button">Open live search</button>`
        : renderGoogleSignInCard()}
    <section class="empty-catalog"><h2>${catalogTitle}</h2><p>${catalogCopy}</p></section>`;
}

function renderSearch() {
  if (!isTestBuild && !state.accessToken) return `<p class="eyebrow">SEARCH</p><h1>Search titles</h1>${renderGoogleSignInCard()}`;
  let resultMarkup = '';
  if (state.loading) resultMarkup = '<div class="info-card"><p>Searching the live catalog…</p></div>';
  else if (state.searchError) resultMarkup = `<div class="info-card warning-card"><h2>Search failed</h2><p>${escapeHtml(state.searchError)}</p></div>`;
  else if (Array.isArray(state.searchResults) && state.searchResults.length) resultMarkup = `<div class="result-list">${state.searchResults.map(renderResultCard).join('')}</div>`;
  else if (Array.isArray(state.searchResults)) resultMarkup = '<div class="empty-catalog"><h2>No matches returned</h2><p>The live catalog returned no results for this search.</p></div>';
  else resultMarkup = '<div class="empty-catalog"><h2>Search the live catalog</h2><p>Enter a title above. No preview or sample results are inserted.</p></div>';
  return `<p class="eyebrow">SEARCH</p><h1>Search live titles</h1>${isTestBuild ? renderGoogleSignInCard() : ''}${renderSearchForm(state.searchQuery)}${resultMarkup}`;
}

function renderDetail() {
  if (state.detailError) return `<p class="eyebrow">DETAILS</p><h1>Title unavailable</h1><section class="info-card warning-card"><p>${escapeHtml(state.detailError)}</p><button class="inline-button" data-page="search" type="button">Back to search</button></section>`;
  if (!state.detail) return `<p class="eyebrow">DETAILS</p><h1>Loading title</h1><div class="info-card"><p>Fetching details from the live catalog…</p></div>`;
  const title = state.detail;
  const poster = safeHttpsUrl(title.poster);
  const artwork = poster ? `<img class="detail-poster" src="${escapeHtml(poster)}" alt="" referrerpolicy="no-referrer">` : '';
  const release = title.releaseDate ? `<p><strong>Release:</strong> ${escapeHtml(title.releaseDate)}</p>` : '';
  const rating = title.rating ? `<p><strong>Rating:</strong> ${escapeHtml(title.rating)}</p>` : '';
  const genres = Array.isArray(title.genres) && title.genres.length ? `<p><strong>Genres:</strong> ${title.genres.map(escapeHtml).join(', ')}</p>` : '';
  return `<p class="eyebrow">LIVE DETAILS</p><h1>${escapeHtml(title.title || state.selectedTitle || 'Title details')}</h1>
    <section class="info-card detail-card">${artwork}<div class="detail-copy">${title.overview ? `<p>${escapeHtml(title.overview)}</p>` : '<p>The catalog returned no description for this title.</p>'}${release}${rating}${genres}<button class="primary-button" data-action="play" type="button">Find streams</button></div></section>
    <button class="inline-button" data-page="search" type="button">Back to search</button>`;
}

function selectedStream() {
  if (!state.playback) return null;
  if (state.selectedStream) return state.selectedStream;
  return state.playback.best || state.playback.streams?.[0] || null;
}

function renderPlayback() {
  if (state.playbackError) return `<p class="eyebrow">PLAYBACK</p><h1>Streams unavailable</h1><section class="info-card warning-card"><p>${escapeHtml(state.playbackError)}</p><p>The backend returned no playable stream data.</p><button class="inline-button" data-page="search" type="button">Back to search</button></section>`;
  if (!state.playback) return `<p class="eyebrow">PLAYBACK</p><h1>Finding streams</h1><section class="info-card"><p>Requesting real stream data from the backend…</p></section>`;
  const stream = selectedStream();
  if (!stream) return `<p class="eyebrow">PLAYBACK</p><h1>No stream returned</h1><section class="info-card warning-card"><p>The live backend returned no stream sources for this title.</p></section>`;
  const mediaUrl = safeHttpsUrl(stream.url);
  const player = mediaUrl && !stream.drm
    ? `<video id="video-player" class="video-player" controls playsinline preload="metadata" src="${escapeHtml(mediaUrl)}"></video><p id="player-status" class="muted-copy">${escapeHtml(stream.quality || 'Auto')} · ${escapeHtml(stream.type || 'stream')}</p>`
    : `<div class="info-card warning-card"><h2>Stream cannot be played in-app</h2><p>${stream.drm ? 'The stream is DRM-protected.' : 'The backend did not return a secure HTTPS media URL.'}</p></div>`;
  const alternatives = Array.isArray(state.playback.streams) && state.playback.streams.length > 1
    ? `<div class="stream-options"><p class="eyebrow">AVAILABLE SOURCES</p>${state.playback.streams.map((item, index) => `<button class="stream-option${item === stream ? ' selected' : ''}" data-action="select-stream" data-index="${index}" type="button">${escapeHtml(item.quality || 'Auto')} · ${escapeHtml(item.type || 'stream')}</button>`).join('')}</div>`
    : '';
  return `<p class="eyebrow">LIVE PLAYBACK</p><h1>${escapeHtml(state.detail?.title || 'Selected title')}</h1>${player}${alternatives}<button class="inline-button" data-page="search" type="button">Back to search</button>`;
}

function renderStatus() {
  const boot = state.bootstrap || {};
  const runtime = boot.runtimeConfig || {};
  const capabilities = Array.isArray(boot.capabilities) ? boot.capabilities : [];
  const originLabel = isNative ? (config.backendOrigin || 'Backend origin is not set in this Android build') : backendOrigin();
  const capMarkup = capabilities.length ? capabilities.map(value => `<span class="capability">${escapeHtml(value)}</span>`).join('') : '<span class="muted-copy">None reported</span>';
  return `<p class="eyebrow">CONNECTION</p><h1>Backend status</h1>
    <section class="info-card success-card"><div class="status-line"><span class="status-dot"></span><strong>Bootstrap validated</strong></div>
      <dl class="config-details"><div><dt>API origin</dt><dd>${escapeHtml(originLabel)}</dd></div><div><dt>Provider</dt><dd>${escapeHtml(boot.displayName || boot.provider || '—')}</dd></div><div><dt>Routing document</dt><dd>${escapeHtml(runtime.state || '—')}</dd></div><div><dt>Fetched at</dt><dd>${escapeHtml(runtime.fetchedAt || '—')}</dd></div></dl>
    </section>
    <section class="info-card"><h2>Configured request types</h2><div class="capability-list">${capMarkup}</div><p>Configuration readiness does not guarantee the upstream accepts a live request. Errors from each request are shown directly.</p></section>`;
}

function renderAccount() {
  const boot = state.bootstrap || {};
  const runtime = boot.runtimeConfig || {};
  if (isTestBuild) return `<p class="eyebrow">ACCOUNT</p><h1>Account sign-in is skipped in this test APK</h1>${renderGoogleSignInCard()}<button class="inline-button" data-page="search" type="button">Return to live search</button>`;
  if (!state.accessToken) return `<p class="eyebrow">ACCOUNT</p><h1>Account access</h1>${renderGoogleSignInCard()}`;
  const expires = state.tokenExpiresAt ? new Date(state.tokenExpiresAt).toLocaleTimeString() : '—';
  return `<p class="eyebrow">ACCOUNT</p><h1>Signed in</h1>
    <section class="info-card account-card"><div class="account-avatar" aria-hidden="true">G</div><div><p class="account-label">Google account</p><p class="account-email">${escapeHtml(state.userEmail || 'Verified account')}</p></div></section>
    <section class="info-card"><h2>Session</h2><dl class="config-details"><div><dt>Access expires</dt><dd>${escapeHtml(expires)}</dd></div><div><dt>Backend</dt><dd>${escapeHtml(runtime.state || 'Ready')}</dd></div><div><dt>Profile</dt><dd>Android manufacturer, model and OS version</dd></div></dl><p>The profile sent with catalog requests contains no Android ID, serial number or advertising ID.</p></section>
    <button class="secondary-button" data-action="signout" type="button">Sign out on this device</button>`;
}

function renderPage() {
  const navPage = ['detail', 'player'].includes(state.activePage) ? 'search' : state.activePage;
  document.querySelectorAll('.nav-button').forEach(button => button.classList.toggle('active', button.dataset.page === navPage));
  if (state.activePage === 'search') pageContent.innerHTML = renderSearch();
  else if (state.activePage === 'detail') pageContent.innerHTML = renderDetail();
  else if (state.activePage === 'player') pageContent.innerHTML = renderPlayback();
  else if (state.activePage === 'account') pageContent.innerHTML = renderAccount();
  else if (state.activePage === 'status') pageContent.innerHTML = renderStatus();
  else pageContent.innerHTML = renderHome();
}

async function runSearch(query) {
  if (!isTestBuild && !state.accessToken) {
    state.activePage = 'account';
    renderPage();
    return;
  }
  const value = String(query || '').trim();
  if (!value) return;
  state.searchQuery = value;
  state.searchResults = null;
  state.searchError = null;
  state.loading = true;
  state.activePage = 'search';
  renderPage();
  try {
    const params = new URLSearchParams({ query: value, page: '1', mediaType: 'multi', provider: state.bootstrap?.provider || 'authorized-upstream' });
    const result = await authenticatedRequest(`/api/catalog/search?${params.toString()}`);
    state.searchResults = Array.isArray(result?.results) ? result.results : [];
  } catch (error) {
    state.searchError = errorMessage(error);
  } finally {
    state.loading = false;
    renderPage();
  }
}

async function openDetail(id, type, title) {
  if (!isTestBuild && !state.accessToken) return;
  state.selectedId = String(id);
  state.selectedType = type || 'movie';
  state.selectedTitle = title || '';
  state.detail = null;
  state.detailError = null;
  state.playback = null;
  state.activePage = 'detail';
  renderPage();
  try {
    const params = new URLSearchParams({ mediaType: state.selectedType, provider: state.bootstrap?.provider || 'authorized-upstream' });
    state.detail = await authenticatedRequest(`/api/catalog/detail/${encodeURIComponent(state.selectedId)}?${params.toString()}`);
  } catch (error) {
    state.detailError = errorMessage(error);
  }
  renderPage();
}

async function findStreams() {
  state.playback = null;
  state.playbackError = null;
  state.selectedStream = null;
  state.activePage = 'player';
  renderPage();
  try {
    const params = new URLSearchParams({ id: state.selectedId, provider: state.bootstrap?.provider || 'authorized-upstream', purpose: 'playback' });
    state.playback = await authenticatedRequest(`/api/streams/resolve?${params.toString()}`);
    if (!state.playback?.best && !state.playback?.streams?.length) state.playbackError = 'The backend returned no stream candidates for this title.';
  } catch (error) {
    state.playbackError = errorMessage(error);
  }
  renderPage();
  attachPlayerErrorHandler();
}

function attachPlayerErrorHandler() {
  const player = document.querySelector('#video-player');
  if (!player) return;
  player.addEventListener('error', () => {
    const status = document.querySelector('#player-status');
    if (status) status.textContent = 'The returned media source could not be opened by this device player.';
  }, { once: true });
}

async function beginGoogleSignIn() {
  if (isTestBuild) {
    showToast('Google sign-in is disabled in this test APK.');
    return;
  }
  if (!isNative) {
    showToast('Google sign-in is available in the Android app.');
    return;
  }
  if (state.googleBusy) return;
  state.googleBusy = true;
  renderPage();
  try {
    const clientProfile = await getClientProfile();
    const codeVerifier = randomBase64Url(32);
    const handoffVerifier = randomBase64Url(32);
    const handoffChallenge = await sha256Base64Url(handoffVerifier);
    localStorage.setItem(HANDOFF_VERIFIER_KEY, handoffVerifier);
    const result = await request('/api/auth/google/start', {
      method: 'POST',
      body: { codeVerifier, handoffChallenge },
      clientProfile,
    });
    const authorizationUrl = safeHttpsUrl(result?.authorizationUrl);
    if (!authorizationUrl) throw new ApiError('Backend returned no valid Google authorization URL.', 502, apiEndpoint('/api/auth/google/start'));
    await openUrl(authorizationUrl);
    showToast('Finish sign-in in your browser. OnStream will open again when it is complete.');
  } catch (error) {
    localStorage.removeItem(HANDOFF_VERIFIER_KEY);
    showToast(errorMessage(error));
  } finally {
    state.googleBusy = false;
    renderPage();
  }
}

async function exchangeOAuthHandoff(handoff) {
  if (isTestBuild || !isNative) return;
  const handoffVerifier = localStorage.getItem(HANDOFF_VERIFIER_KEY);
  if (!handoffVerifier || !handoff) {
    localStorage.removeItem(HANDOFF_VERIFIER_KEY);
    showToast('Sign-in could not be linked to this app session. Start Google sign-in again.');
    return;
  }
  try {
    const clientProfile = await getClientProfile();
    const result = await request('/api/auth/google/exchange', {
      method: 'POST',
      body: { handoff, handoffVerifier },
      clientProfile,
    });
    if (!result?.access_token || !Number.isFinite(Number(result?.expires_in))) {
      throw new ApiError('Backend did not issue a valid OnStream session.', 502, apiEndpoint('/api/auth/google/exchange'));
    }
    saveSession({ accessToken: result.access_token, expiresIn: result.expires_in, email: result.user?.email || '' });
    state.activePage = 'home';
    state.searchResults = null;
    showToast('Google sign-in complete. The live catalog is ready.');
  } catch (error) {
    clearSession();
    showToast(errorMessage(error));
  } finally {
    localStorage.removeItem(HANDOFF_VERIFIER_KEY);
    renderPage();
  }
}

async function handleDeepLink(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return; }
  if (url.protocol !== 'onstream:' || url.hostname !== 'auth' || url.pathname !== '/callback') return;
  const error = url.searchParams.get('error');
  if (error) {
    localStorage.removeItem(HANDOFF_VERIFIER_KEY);
    const message = error === 'not_authorized'
      ? 'This Google account is not enabled for OnStream.'
      : error === 'cancelled'
        ? 'Google sign-in was cancelled.'
        : 'Google sign-in could not be completed. Try again.';
    showToast(message);
    state.activePage = 'account';
    renderPage();
    return;
  }
  const handoff = url.searchParams.get('handoff');
  if (handoff) await exchangeOAuthHandoff(handoff);
}

async function initializeDeepLinks() {
  if (!isNative || isTestBuild) return;
  try {
    await onOpenUrl(urls => {
      for (const value of urls || []) void handleDeepLink(value);
    });
    const initialUrls = await getCurrentDeepLinks();
    for (const value of initialUrls || []) await handleDeepLink(value);
  } catch (error) {
    showToast(`OAuth callback listener is unavailable: ${String(error?.message || error)}`);
  }
}

async function loadBootstrap({ showGate = true } = {}) {
  if (showGate) showStartup();
  document.querySelector('#loading-message').textContent = 'Checking secure connection and required runtime configuration…';
  try {
    const bootstrap = await request('/api/bootstrap');
    if (!bootstrap?.ready) {
      const runtime = bootstrap?.runtimeConfig || {};
      const detail = runtime.state === 'unavailable'
        ? 'The backend could not fetch and validate its upstream runtime-routing document. Check the Vercel runtime endpoint and logs.'
        : `Backend bootstrap is incomplete (routing document: ${runtime.state || 'unknown'}). Verify server-only signing settings in Vercel.`;
      showFailure({ phase: 'backend-readiness', endpoint: apiEndpoint('/api/bootstrap'), status: 200, detail });
      return;
    }
    state.bootstrap = bootstrap;
    if (!isTestBuild && state.accessToken && !(await verifyStoredSession())) clearSession();
    startup.hidden = true;
    app.hidden = false;
    renderPage();
  } catch (error) {
    showFailure({ phase: 'backend-bootstrap', endpoint: error.endpoint || apiEndpoint('/api/bootstrap'), status: error.status, detail: error.message });
  }
}

document.querySelector('#retry-button').addEventListener('click', () => loadBootstrap());
document.querySelector('#refresh-button').addEventListener('click', () => loadBootstrap({ showGate: true }));
document.addEventListener('submit', event => {
  if (event.target?.id !== 'search-form') return;
  event.preventDefault();
  runSearch(new FormData(event.target).get('query'));
});
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.page) {
    state.activePage = button.dataset.page;
    renderPage();
    return;
  }
  if (button.dataset.action === 'google-signin') {
    void beginGoogleSignIn();
    return;
  }
  if (button.dataset.action === 'signout') {
    clearSession();
    state.activePage = 'account';
    renderPage();
    showToast('Signed out on this device.');
    return;
  }
  if (button.dataset.action === 'detail') {
    const title = button.closest('.result-card')?.querySelector('h2')?.textContent || '';
    void openDetail(button.dataset.id, button.dataset.type, title);
    return;
  }
  if (button.dataset.action === 'play') {
    void findStreams();
    return;
  }
  if (button.dataset.action === 'select-stream') {
    state.selectedStream = state.playback?.streams?.[Number(button.dataset.index)] || null;
    renderPage();
    attachPlayerErrorHandler();
  }
});

readStoredSession();
void initializeDeepLinks().finally(() => loadBootstrap());
