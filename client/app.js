const REQUIRED_KEYS = ['configVersion', 'fallbackApi', 'media_resolution', 'update_config_source', 'update_config_v2'];
const EXPECTED_ENDPOINT = 'https://api.filmdoos.com/v2/client-config';
const startup = document.querySelector('#startup');
const app = document.querySelector('#application');
const loadingState = document.querySelector('#loading-state');
const errorState = document.querySelector('#error-state');
const pageContent = document.querySelector('#page-content');
let loadedConfig = null;
let activePage = 'home';

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function showStartup() {
  startup.hidden = false;
  app.hidden = true;
  loadingState.hidden = false;
  errorState.hidden = true;
}

function showFailure(result) {
  app.hidden = true;
  startup.hidden = false;
  loadingState.hidden = true;
  errorState.hidden = false;
  document.querySelector('#error-phase').textContent = result.phase || 'native-bridge';
  document.querySelector('#error-endpoint').textContent = result.endpoint || EXPECTED_ENDPOINT;
  document.querySelector('#error-status').textContent = result.httpStatus ? String(result.httpStatus) : 'Not received';
  document.querySelector('#error-reason').textContent = result.detail || 'The configuration request failed before validation completed.';
}

function renderPage() {
  document.querySelectorAll('.nav-button').forEach(button => button.classList.toggle('active', button.dataset.page === activePage));
  if (activePage === 'search') {
    pageContent.innerHTML = `
      <p class="eyebrow">LIVE SEARCH</p>
      <h1>Search is unavailable</h1>
      <section class="info-card warning-card">
        <h2>No catalog request was sent</h2>
        <p>The configuration response contains routing information only. The catalog API requires server-side signing material that is not part of this APK, so live search is disabled here.</p>
        <p>No sample titles or fabricated search results are shown.</p>
      </section>`;
    return;
  }
  if (activePage === 'settings') {
    pageContent.innerHTML = `
      <p class="eyebrow">CONNECTION STATUS</p>
      <h1>Runtime configuration</h1>
      <section class="info-card success-card">
        <div class="status-line"><span class="status-dot"></span><strong>Fetched and validated</strong></div>
        <dl class="config-details">
          <div><dt>Endpoint</dt><dd>${escapeHtml(loadedConfig.endpoint)}</dd></div>
          <div><dt>HTTP status</dt><dd>${escapeHtml(loadedConfig.httpStatus)}</dd></div>
          <div><dt>Validated fields</dt><dd>${REQUIRED_KEYS.map(escapeHtml).join(', ')}</dd></div>
        </dl>
      </section>
      <section class="info-card warning-card">
        <h2>Catalog status: unavailable</h2>
        <p>The runtime configuration does not provide catalog credentials. This APK does not include BFF signing material, so catalog and playback calls are not enabled.</p>
      </section>`;
    return;
  }
  pageContent.innerHTML = `
    <p class="eyebrow">HOME</p>
    <h1>OnStream is ready</h1>
    <section class="info-card success-card">
      <div class="status-line"><span class="status-dot"></span><strong>Required configuration loaded</strong></div>
      <p>The routing document was fetched from the selected configuration endpoint and all required fields were validated.</p>
      <p class="endpoint">${escapeHtml(loadedConfig.endpoint)}</p>
    </section>
    <section class="empty-catalog" aria-live="polite">
      <div class="empty-mark" aria-hidden="true">—</div>
      <h2>No live catalog data</h2>
      <p>This configuration response does not include a movie feed. The app will not fill the screen with preview titles.</p>
    </section>
    <section class="info-card warning-card">
      <h2>Why titles are not shown</h2>
      <p>Catalog requests require server-side signing material. The config endpoint supplies routing information, not those credentials, and the APK does not contain them.</p>
      <button class="inline-button" data-page="search" type="button">View search status</button>
    </section>`;
}

async function loadConfiguration() {
  showStartup();
  document.querySelector('#loading-message').textContent = 'Connecting to the secure runtime configuration endpoint…';
  const invoke = window.__TAURI__?.core?.invoke;
  if (typeof invoke !== 'function') {
    showFailure({ phase: 'native-bridge', endpoint: EXPECTED_ENDPOINT, detail: 'The native Tauri bridge is unavailable. Open the installed Android app to load its required configuration.' });
    return;
  }
  try {
    const result = await invoke('fetch_runtime_config');
    if (!result?.ok) {
      showFailure(result || { phase: 'validation', endpoint: EXPECTED_ENDPOINT, detail: 'The configuration command returned no result.' });
      return;
    }
    loadedConfig = result;
    activePage = 'home';
    startup.hidden = true;
    app.hidden = false;
    renderPage();
  } catch {
    showFailure({ phase: 'native-bridge', endpoint: EXPECTED_ENDPOINT, detail: 'The native configuration command did not complete. Check the app installation and try again.' });
  }
}

document.querySelector('#retry-button').addEventListener('click', loadConfiguration);
document.querySelector('#refresh-button').addEventListener('click', loadConfiguration);
document.addEventListener('click', event => {
  const button = event.target.closest('[data-page]');
  if (!button) return;
  activePage = button.dataset.page;
  renderPage();
});

loadConfiguration();
