const startup = document.querySelector('#startup');
const app = document.querySelector('#application');
const loadingState = document.querySelector('#loading-state');
const errorState = document.querySelector('#error-state');
const pageContent = document.querySelector('#page-content');
const config = window.__ONSTREAM_CONFIG__ || { backendOrigin: '' };
const nativeInvoke = window.__TAURI__?.core?.invoke;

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
  loading: false,
  accessToken: null,
  tokenExpiresAt: 0,
};

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const isNative = typeof nativeInvoke === 'function';
const isTauriShell = isNative || window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost';
const backendOrigin = () => String(config.backendOrigin || (isNative ? '' : window.location.origin)).replace(/\/$/, '');
const apiEndpoint = path => `${backendOrigin() || '(missing backend origin)'}${path}`;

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

function parseApiError(body, status) {
  return body?.error?.message || body?.message || `Backend returned HTTP ${status}.`;
}

async function request(path, { method = 'GET', body, authorization } = {}) {
  const endpoint = apiEndpoint(path);
  if (!path.startsWith('/api/')) throw new ApiError('Requests must remain under /api/.', 0, endpoint);
  if (isTauriShell && !isNative) throw new ApiError('The native Tauri backend bridge is unavailable in this app build.', 0, endpoint);
  if (isNative) {
    try {
      const response = await nativeInvoke('backend_request', {
        path,
        method,
        body: body === undefined ? null : body,
        authorization: authorization || null,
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
    response = await fetch(new URL(path, `${backendOrigin()}/`).href, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(authorization ? { authorization } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error',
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

async function accessToken() {
  if (state.accessToken && state.tokenExpiresAt > Date.now() + 30_000) return state.accessToken;
  const payload = await request('/api/auth/token', { method: 'POST', body: {} });
  if (!payload?.access_token) throw new ApiError('Backend did not issue a playback access token.', 200, apiEndpoint('/api/auth/token'));
  state.accessToken = payload.access_token;
  state.tokenExpiresAt = Date.now() + Math.max(60, Number(payload.expires_in) || 900) * 1000;
  return state.accessToken;
}

async function authenticatedRequest(path) {
  const token = await accessToken();
  return request(path, { authorization: `Bearer ${token}` });
}

async function loadBootstrap() {
  showStartup();
  document.querySelector('#loading-message').textContent = 'Checking the secure backend and required runtime configuration…';
  try {
    const bootstrap = await request('/api/bootstrap');
    if (!bootstrap?.ready) {
      const runtime = bootstrap?.runtimeConfig || {};
      const detail = runtime.state === 'unavailable'
        ? 'The backend could not fetch and validate its upstream runtime-routing document. Check its Vercel runtime logs and configured endpoint.'
        : `Backend bootstrap is incomplete (provider readiness: ${Boolean(bootstrap?.ready)}; routing document: ${runtime.state || 'unknown'}). Verify the server-only signing settings in Vercel.`;
      showFailure({ phase: 'backend-readiness', endpoint: apiEndpoint('/api/bootstrap'), status: 200, detail });
      return;
    }
    state.bootstrap = bootstrap;
    state.activePage = 'home';
    startup.hidden = true;
    app.hidden = false;
    renderPage();
  } catch (error) {
    showFailure({ phase: 'backend-bootstrap', endpoint: error.endpoint || apiEndpoint('/api/bootstrap'), status: error.status, detail: error.message });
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

function renderSearchForm(value = '') {
  return `<form id="search-form" class="search-form">
    <label class="visually-hidden" for="search-query">Search the live catalog</label>
    <input id="search-query" name="query" type="search" value="${escapeHtml(value)}" placeholder="Search movies and series" autocomplete="off" maxlength="120" required>
    <button class="primary-button search-button" type="submit">Search</button>
  </form>`;
}

function renderResultCard(item) {
  const poster = safeHttpsUrl(item.poster);
  const posterMarkup = poster
    ? `<img class="poster" src="${escapeHtml(poster)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : '';
  const overview = item.overview ? `<p>${escapeHtml(item.overview)}</p>` : '';
  const release = item.releaseDate ? `<span>${escapeHtml(item.releaseDate)}</span>` : '';
  return `<article class="result-card">
    ${posterMarkup}
    <div class="result-copy">
      <h2>${escapeHtml(item.title || 'Untitled')}</h2>
      <div class="result-meta"><span>${escapeHtml(item.type || 'title')}</span>${release}</div>
      ${overview}
      <button class="inline-button" data-action="detail" data-id="${escapeHtml(item.id)}" data-type="${escapeHtml(item.type || 'movie')}" type="button">View details</button>
    </div>
  </article>`;
}

function renderHome() {
  return `<p class="eyebrow">LIVE BACKEND</p>
    <h1>Find something to watch</h1>
    <section class="info-card success-card">
      <div class="status-line"><span class="status-dot"></span><strong>Backend ready</strong></div>
      <p>Search and detail requests use the live OnStream backend. Results and artwork appear only when returned by the catalog.</p>
    </section>
    ${renderSearchForm(state.searchQuery)}
    <section class="empty-catalog">
      <h2>No browse feed is configured</h2>
      <p>The upstream browse-list contract is not verified yet, so Home does not show invented titles. Search the live catalog instead.</p>
    </section>`;
}

function renderSearch() {
  let resultMarkup = '';
  if (state.loading) resultMarkup = '<div class="info-card"><p>Searching the live catalog…</p></div>';
  else if (state.searchError) resultMarkup = `<div class="info-card warning-card"><h2>Search failed</h2><p>${escapeHtml(state.searchError)}</p></div>`;
  else if (Array.isArray(state.searchResults) && state.searchResults.length) {
    resultMarkup = `<div class="result-list">${state.searchResults.map(renderResultCard).join('')}</div>`;
  } else if (Array.isArray(state.searchResults)) {
    resultMarkup = '<div class="empty-catalog"><h2>No matches returned</h2><p>The live catalog returned no results for this search.</p></div>';
  } else {
    resultMarkup = '<div class="empty-catalog"><h2>Search the live catalog</h2><p>Enter a title above. No preview or sample results are inserted.</p></div>';
  }
  return `<p class="eyebrow">SEARCH</p><h1>Search titles</h1>${renderSearchForm(state.searchQuery)}${resultMarkup}`;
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
    <section class="info-card detail-card">${artwork}<div class="detail-copy">${title.overview ? `<p>${escapeHtml(title.overview)}</p>` : '<p>The catalog returned no description for this title.</p>'}${release}${rating}${genres}
      <button class="primary-button" data-action="play" type="button">Find streams</button>
    </div></section>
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
  const originLabel = isNative ? (config.backendOrigin || 'Not set in this Android build') : backendOrigin();
  const capMarkup = capabilities.length ? capabilities.map(value => `<span class="capability">${escapeHtml(value)}</span>`).join('') : '<span class="muted-copy">None reported</span>';
  return `<p class="eyebrow">CONNECTION STATUS</p><h1>Backend status</h1>
    <section class="info-card success-card"><div class="status-line"><span class="status-dot"></span><strong>Bootstrap validated</strong></div>
      <dl class="config-details"><div><dt>API origin</dt><dd>${escapeHtml(originLabel)}</dd></div><div><dt>Provider</dt><dd>${escapeHtml(boot.displayName || boot.provider || '—')}</dd></div><div><dt>Routing document</dt><dd>${escapeHtml(runtime.state || '—')}</dd></div><div><dt>Fetched at</dt><dd>${escapeHtml(runtime.fetchedAt || '—')}</dd></div></dl>
    </section>
    <section class="info-card"><h2>Configured request types</h2><div class="capability-list">${capMarkup}</div><p>Configured paths indicate server support; live catalog success still depends on the upstream accepting each request.</p></section>
    <section class="info-card warning-card"><h2>Bootstrap is not a catalog health check</h2><p>A successful bootstrap confirms configuration only. Each live catalog request can still be rejected by the upstream, and the app reports that result directly.</p></section>`;
}

function renderPage() {
  const navPage = ['detail', 'player'].includes(state.activePage) ? 'search' : state.activePage;
  document.querySelectorAll('.nav-button').forEach(button => button.classList.toggle('active', button.dataset.page === navPage));
  if (state.activePage === 'search') pageContent.innerHTML = renderSearch();
  else if (state.activePage === 'detail') pageContent.innerHTML = renderDetail();
  else if (state.activePage === 'player') pageContent.innerHTML = renderPlayback();
  else if (state.activePage === 'status') pageContent.innerHTML = renderStatus();
  else pageContent.innerHTML = renderHome();
}

async function runSearch(query) {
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
    const result = await request(`/api/catalog/search?${params.toString()}`);
    state.searchResults = Array.isArray(result?.results) ? result.results : [];
  } catch (error) {
    state.searchError = error.status === 403
      ? `The catalog upstream denied this signed request (HTTP 403). ${error.message}`
      : error.message;
  } finally {
    state.loading = false;
    renderPage();
  }
}

async function openDetail(id, type, title) {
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
    state.detail = await request(`/api/catalog/detail/${encodeURIComponent(state.selectedId)}?${params.toString()}`);
  } catch (error) {
    state.detailError = error.status === 403
      ? `The catalog upstream denied this detail request (HTTP 403). ${error.message}`
      : error.message;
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
    state.playbackError = error.message;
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

document.querySelector('#retry-button').addEventListener('click', loadBootstrap);
document.querySelector('#refresh-button').addEventListener('click', loadBootstrap);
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
  if (button.dataset.action === 'detail') {
    const card = button.closest('.result-card');
    const title = card?.querySelector('h2')?.textContent || '';
    openDetail(button.dataset.id, button.dataset.type, title);
    return;
  }
  if (button.dataset.action === 'play') {
    findStreams();
    return;
  }
  if (button.dataset.action === 'select-stream') {
    state.selectedStream = state.playback?.streams?.[Number(button.dataset.index)] || null;
    renderPage();
    attachPlayerErrorHandler();
  }
});

loadBootstrap();
