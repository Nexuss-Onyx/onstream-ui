const ASSET = (name) => `/assets/${name}`;
const art = ['glass-city.svg','desert-world.svg','neon-city.svg','red-room.svg','space-portrait.svg','fantasy-forest.svg','blue-world.svg','anime-summer.svg'];
const make = (id,title,file,type='movie',genres=[]) => ({id,title,poster:ASSET(file),type,genres});
const MOVIES = [
  make('avengers-doomsday','Avengers: Doomsday',art[0]), make('dune-part-three','Dune: Part Three',art[1]), make('spider-man-brand-new-day','Spider-Man: Brand New Day',art[2]),
  make('proxies','Proxies',art[3]), make('ray-gunn','Ray Gunn',art[4]), make('recep-ivedik-8','Recep Ivedik 8 - Part 1: On Tab',art[5]),
  make('f1','F1',art[6]), make('the-gorge','The Gorge',art[4]), make('home-alone','Home Alone',art[3]),
  make('the-fall','The Fall',art[7]), make('last-light','Last Light',art[0]), make('under-current','Under Current',art[1]),
];
const SHOWS = [
  make('eshref-tek','Eshref Tek',art[0],'tv'), make('running-man','Running Man',art[5],'tv'), make('tagesschau','Tagesschau',art[6],'tv'),
  make('goede-tijden','Goede Tijden, Slechte Tijden',art[4],'tv'), make('watch-what-happens','Watch What Happens Live with Andy Cohen',art[7],'tv'), make('game-of-thrones','Game of Thrones',art[5],'tv'),
  make('doraemon','Doraemon',art[7],'tv'), make('tonight-show','The Tonight Show',art[4],'tv'), make('late-show','Late Show',art[2],'tv'),
];
const ANIME = [
  make('doraemon-anime','Doraemon',art[7],'tv'), make('chibi-maruko','Chibi Maruko-chan',art[7],'tv'), make('ninja-boy-rantaro','Ninja Boy Rantaro',art[7],'tv'), make('pokemon','Pokémon',art[4],'tv'),
];
const APPLE = [make('f1-apple','F1',art[6]), make('men-in-black','Men in Black',art[2]), make('the-gorge-apple','The Gorge',art[4]), make('war-kid','War of the Kid',art[5])];
const NETFLIX = [MOVIES[2],MOVIES[3],MOVIES[4],MOVIES[1],MOVIES[8]];
const UPCOMING = [MOVIES[0],MOVIES[2],make('ramayana','Ramayana: Rise of a Legend',art[5]),MOVIES[4]];

const content = document.querySelector('#content');
const bottomNav = document.querySelector('#bottom-nav');
const overlayRoot = document.querySelector('#overlay-root');
let activeTab = 'home';
let currentPage = 'home';
let homeMode = 'trending';
let movieFilter = 'All';
let gridExpanded = false;
let selectedTitle = MOVIES[0];
let catalogProvider = null;
let liveTrending = [];
let liveMovies = [];
let savedIds = new Set(JSON.parse(localStorage.getItem('moviespro-watchlist') || '[]'));
let savedItems = JSON.parse(localStorage.getItem('moviespro-watchlist-items') || '{}');
const titleRegistry = new Map([...MOVIES,...SHOWS,...ANIME,...APPLE,...UPCOMING].map(item => [String(item.id),item]));
let noticeTimer;
let catalogStatus = { state: 'loading', message: 'Loading runtime configuration…' };

const escapeHtml = (v='') => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const assetFor = (item, i=0) => item.poster || ASSET(art[i % art.length]);
const itemFor = id => titleRegistry.get(String(id)) || savedItems[String(id)] || selectedTitle;
function card(item, i=0, grid=false) {
  titleRegistry.set(String(item.id),item);
  const cls = grid ? 'grid-card' : 'poster-card';
  return `<button class="${cls}" data-open="${escapeHtml(item.id)}" aria-label="Open ${escapeHtml(item.title)}"><img class="poster-image" src="${escapeHtml(assetFor(item,i))}" alt="" loading="lazy"><span class="poster-name">${escapeHtml(item.title)}</span></button>`;
}
function row(title, items, action='See all', target='movies') {
  return `<section class="row-section home-row"><div class="section-heading"><h2 class="section-title">${escapeHtml(title)}</h2>${action?`<button class="more-link" data-browse="${target}">${escapeHtml(action)} ›</button>`:''}</div><div class="poster-row">${items.map((item,i)=>card(item,i)).join('')}</div></section>`;
}
function statusBanner() {
  const state = catalogStatus.state === 'connected' ? 'connected' : catalogStatus.state === 'loading' ? 'loading' : 'offline';
  return `<div class="connection-status ${state}" role="status">${escapeHtml(catalogStatus.message)}</div>`;
}
function feature(item, sideLeft, sideRight, detailed=false) {
  titleRegistry.set(String(item.id),item);
  const cls = detailed ? 'detail-carousel' : 'feature-track';
  const l = sideLeft || MOVIES[1], r = sideRight || MOVIES[2];
  return `<div class="${cls}"><button class="feature-side left" data-open="${escapeHtml(l.id)}"><img src="${escapeHtml(assetFor(l,1))}" alt=""></button><button class="feature-poster" data-open="${escapeHtml(item.id)}"><img src="${escapeHtml(assetFor(item,0))}" alt="${escapeHtml(item.title)}"></button><button class="feature-side right" data-open="${escapeHtml(r.id)}"><img src="${escapeHtml(assetFor(r,2))}" alt=""></button></div>`;
}
function controls(item, details=false) {
  const saved = savedIds.has(String(item.id));
  return `<div class="feature-actions ${details?'detail-actions':''}"><button class="action-mini" data-open="${escapeHtml(item.id)}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 10v7m0-11h.01" stroke="#000" stroke-width="2.5" fill="none"/></svg><span>Detail</span></button><button class="watch-now" data-play="${escapeHtml(item.id)}">WATCH NOW</button><button class="action-mini" data-save="${escapeHtml(item.id)}"><svg class="bookmark" viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg><span>${saved?'Added':'Add List'}</span></button></div>`;
}
function homePage() {
  const hero = liveTrending[0] || MOVIES[0];
  const trending = liveTrending.length ? liveTrending : (homeMode === 'trending' ? [MOVIES[0],MOVIES[1],MOVIES[4],MOVIES[9],MOVIES[2]] : [MOVIES[2],MOVIES[3],MOVIES[0],MOVIES[7],MOVIES[1]]);
  const movies = liveMovies.length ? liveMovies : MOVIES;
  return `${statusBanner()}<div class="home-tabs"><button class="home-tab ${homeMode==='trending'?'active':''}" data-home-mode="trending">Trending</button><button class="home-tab ${homeMode==='popular'?'active':''}" data-home-mode="popular">Popular</button></div>
    <section class="featured">${feature(hero, MOVIES[2], MOVIES[1])}<div class="feature-title">${escapeHtml(hero.title)}</div><div class="feature-meta">Movie&nbsp; · &nbsp;Sci-Fi · Action · Adventure</div>${controls(hero)}</section>
    ${row(homeMode==='trending'?'Trending':'Popular',trending,'','movies')}
    <section class="row-section ott-heading"><div class="section-heading"><h2 class="section-title">Streaming on OTT</h2><button class="more-link" data-browse="movies">Browse by OTT ›</button></div><h3 class="ott-label">Netflix</h3><div class="poster-row">${NETFLIX.map((x,i)=>card(x,i)).join('')}</div><h3 class="ott-label">Apple TV+</h3><div class="poster-row">${APPLE.map((x,i)=>card(x,i)).join('')}</div></section>
    ${row('Movies',movies.slice(0,6),'More','movies')}
    ${row('Latest Movies',movies.slice(0,6),'More','movies')}
    ${row('TV Shows',SHOWS,'More','tv')}
    ${row('Anime',ANIME,'More','tv')}
    ${row('Upcoming',UPCOMING,'More','movies')}`;
}
function pageTitle(title){return `<h1 class="page-title">${escapeHtml(title)}</h1>`}
function movieListPage(isTv=false) {
  const base = isTv ? [...SHOWS,...ANIME] : (liveMovies.length ? liveMovies : MOVIES);
  const title = isTv ? 'TV Shows' : 'Movies';
  const filtered = isTv || movieFilter==='All' ? base : movieFilter==='Netflix' ? NETFLIX : APPLE;
  const visible = gridExpanded ? [...filtered,...filtered.slice(0,6)] : filtered;
  const chips = isTv ? '' : `<div class="filter-chips">${['All','Netflix','Apple TV+'].map(x=>`<button class="filter-chip ${movieFilter===x?'active':''}" data-filter="${escapeHtml(x)}">${escapeHtml(x)}</button>`).join('')}</div>`;
  return `<section class="list-page">${pageTitle(title)}${statusBanner()}${chips}<div class="poster-grid">${visible.map((item,i)=>card(item,i,true)).join('')}</div><button class="load-more" data-load-more>LOAD MORE</button></section>`;
}
function homeDetailPage(item) {
  const overview = item.overview ? `<p class="detail-overview">${escapeHtml(item.overview)}</p>` : '';
  return `<section class="detail-page">${statusBanner()}${feature(item,MOVIES[2],MOVIES[1],true)}<div class="detail-info"><h1>${escapeHtml(item.title)}</h1><p>${item.type==='tv'?'TV Series':'Movie'} &nbsp;·&nbsp; ${escapeHtml((item.genres||[]).join(' · ') || 'Sci-Fi · Action · Adventure')}</p>${overview}</div>${controls(item,true)}${row('Trending',liveTrending.length?liveTrending:[MOVIES[0],MOVIES[1],MOVIES[4],MOVIES[9],MOVIES[2]],'More','movies')}<div style="height:50px"></div></section>`;
}
function listItemsPage(title, items, emptyTitle, emptyText) {
  return `<section class="watchlist-page">${pageTitle(title)}${items.length?`<div class="poster-grid">${items.map((x,i)=>card(x,i,true)).join('')}</div>`:`<div class="empty-state"><svg class="empty-icon" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 7h26v35l-13-8-13 8z"/><path d="M18 17h12"/></svg><h2>${escapeHtml(emptyTitle)}</h2><p>${escapeHtml(emptyText)}</p></div>`}</section>`;
}
function morePage(){return `<section class="more-page">${pageTitle('More')}<div class="profile-card"><div class="profile-avatar">U</div><div><strong>Guest</strong><small>MoviesPro account</small></div></div>${[['Downloads','downloads'],['Recently Watched','history'],['Watch List','watchlist'],['Settings','settings'],['About','about']].map(([name,action])=>`<button class="utility-row" data-action="${action}"><span>${name}</span><span class="arrow">›</span></button>`).join('')}</section>`}
function utilityPage(title, message){return `<section class="utility-page">${pageTitle(title)}<div class="empty-state"><svg class="empty-icon" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M24 5v18l11 7"/><circle cx="24" cy="24" r="19"/></svg><h2>${escapeHtml(message)}</h2><p>Items you choose in MoviesPro will appear here.</p></div></section>`}
function setActiveNav(tab){bottomNav.querySelectorAll('.nav-item').forEach(btn=>btn.classList.toggle('active',btn.dataset.tab===tab));}
function render() {
  setActiveNav(activeTab);
  if(currentPage==='home') content.innerHTML=homePage();
  else if(currentPage==='movies') content.innerHTML=movieListPage(false);
  else if(currentPage==='tv') content.innerHTML=movieListPage(true);
  else if(currentPage==='detail') content.innerHTML=homeDetailPage(selectedTitle);
  else if(currentPage==='watchlist') content.innerHTML=listItemsPage('Watch List',[...savedIds].map(itemFor),'Your list is empty','Save a title and it will be ready for later.');
  else if(currentPage==='more') content.innerHTML=morePage();
  else if(currentPage==='downloads') content.innerHTML=utilityPage('Downloads','No downloads yet');
  else if(currentPage==='history') content.innerHTML=utilityPage('Recently Watched','Nothing watched yet');
  else if(currentPage==='profile') content.innerHTML=utilityPage('Profile','Welcome to MoviesPro');
  else if(currentPage==='settings') content.innerHTML=`<section class="utility-page">${pageTitle('Settings')}<div class="utility-row"><span>Appearance</span><span>Dark</span></div><div class="utility-row"><span>Catalog provider</span><span>${escapeHtml(catalogProvider||'Local preview')}</span></div></section>`;
  else if(currentPage==='about') content.innerHTML=`<section class="utility-page">${pageTitle('About')}<p style="color:#777984;font-size:13px;line-height:1.6">MoviesPro brings your catalog together in one place.</p></section>`;
  content.scrollTop=0;
}
function openPage(page, tab=page){currentPage=page;activeTab=tab;render();}
function showNotice(text){clearTimeout(noticeTimer);document.querySelector('.notices')?.remove();const n=document.createElement('div');n.className='notices';n.textContent=text;document.body.append(n);noticeTimer=setTimeout(()=>n.remove(),1700);}
async function openTitle(id){selectedTitle=itemFor(id);overlayRoot.innerHTML='';currentPage='detail';render();if(!catalogProvider||selectedTitle.source!==catalogProvider)return;try{const r=await fetch(`/api/catalog/detail/${encodeURIComponent(id)}?provider=${encodeURIComponent(catalogProvider)}&mediaType=${encodeURIComponent(selectedTitle.type||'movie')}`);if(!r.ok)throw new Error('detail unavailable');const detail=await r.json();selectedTitle={...selectedTitle,...detail,poster:detail.poster||selectedTitle.poster};titleRegistry.set(String(id),selectedTitle);if(currentPage==='detail')render();}catch{showNotice('Live title details are currently unavailable');}}
function saveTitle(id){const key=String(id),offset=content.scrollTop;if(savedIds.has(key)){savedIds.delete(key);delete savedItems[key];showNotice('Removed from Watch List');}else{savedIds.add(key);savedItems[key]=itemFor(key);showNotice('Added to Watch List');}localStorage.setItem('moviespro-watchlist',JSON.stringify([...savedIds]));localStorage.setItem('moviespro-watchlist-items',JSON.stringify(savedItems));render();content.scrollTop=offset;}
function openSearch(){overlayRoot.innerHTML=`<div class="overlay-backdrop" data-overlay-close><button class="dialog-close" aria-label="Close search" data-overlay-close>×</button><div class="search-dialog" role="dialog" aria-modal="true" aria-label="Search MoviesPro"><label class="search-box"><svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="7.2"/><path d="m16.4 16.4 5 5"/></svg><input id="search-input" type="search" placeholder="Search movies and TV shows" autocomplete="off"></label><p class="dialog-hint">${catalogProvider?'Live catalog search':'Preview search only; runtime config is unavailable'}</p><div id="search-results" class="search-results"></div></div></div>`;const input=document.querySelector('#search-input');input.focus();let timer;input.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>searchTitles(input.value),180);});}
async function searchTitles(q){const out=document.querySelector('#search-results');if(!out)return;if(!q.trim()){out.innerHTML='';return;}let results;if(catalogProvider){try{const r=await fetch(`/api/catalog/search?provider=${encodeURIComponent(catalogProvider)}&mediaType=multi&query=${encodeURIComponent(q)}`);if(!r.ok)throw new Error('search unavailable');const data=await r.json();results=(data.results||[]).map((x,i)=>({...x,poster:x.poster||ASSET(art[i%art.length])}));}catch{out.innerHTML='<div class="empty-state search-message" role="status"><p>Live search is temporarily unavailable.</p></div>';return;}}else{results=[...MOVIES,...SHOWS].filter(x=>x.title.toLowerCase().includes(q.toLowerCase()));}
out.innerHTML=results.length?results.map((x,i)=>card(x,i,true)).join(''):`<div class="empty-state search-message"><p>${catalogProvider?'No matching live titles':'No matching preview titles'}</p></div>`;}
async function loadCatalog(){catalogStatus={state:'loading',message:'Loading runtime configuration…'};try{const r=await fetch('/api/bootstrap');if(!r.ok)throw new Error('bootstrap unavailable');const bootstrap=await r.json();if(bootstrap.runtimeConfig?.available){const providersResponse=await fetch('/api/providers');const providerData=providersResponse.ok?await providersResponse.json():{providers:[]};const provider=providerData.providers?.find(p=>p.ready&&p.capabilities?.includes('search')&&p.capabilities?.includes('detail'));if(provider){catalogProvider=provider.id;catalogStatus={state:'connected',message:'Runtime config loaded · live catalog requests can be attempted; feeds remain local preview.'};}else{catalogProvider=null;catalogStatus={state:'offline',message:'Runtime config loaded · live feed mapping is unavailable; showing local preview.'};}}else{catalogProvider=null;catalogStatus={state:'offline',message:'Offline preview · runtime config is unavailable.'};}}catch{catalogProvider=null;catalogStatus={state:'offline',message:'Offline preview · runtime config is unavailable.'};}if(currentPage==='home'||currentPage==='movies'||currentPage==='tv'||currentPage==='detail')render();}

async function playTitle(id){const item=itemFor(id);if(!catalogProvider||item.source!==catalogProvider){showNotice('Playback is unavailable for local preview titles');return;}showNotice('Resolving a supported stream…');try{const params=new URLSearchParams({id:String(id),provider:catalogProvider,season:String(item.season||''),episode:String(item.episode||'')});const r=await fetch(`/api/streams/resolve?${params}`);if(!r.ok)throw new Error('stream unavailable');const data=await r.json();const stream=data.best;if(!stream||stream.drm){showNotice('No browser-compatible stream is available');return;}const nativeHls=document.createElement('video').canPlayType('application/vnd.apple.mpegurl');if(stream.type==='hls'&&!nativeHls){showNotice('A stream was found, but this browser cannot play HLS natively');return;}if(!['hls','mp4'].includes(stream.type)){showNotice('This browser cannot play the returned stream format');return;}overlayRoot.innerHTML=`<div class="overlay-backdrop player-backdrop" data-overlay-close><div class="player-dialog" role="dialog" aria-modal="true" aria-label="${escapeHtml(item.title)}"><button class="dialog-close" aria-label="Close player" data-overlay-close>×</button><video controls playsinline title="${escapeHtml(item.title)}"></video></div></div>`;const video=overlayRoot.querySelector('video');video.src=stream.proxyUrl||stream.url;video.play().catch(()=>showNotice('Press play to start the stream'));}catch{showNotice('Playback is currently unavailable for this title');}}

document.addEventListener('click',event=>{
  if(event.target.classList.contains('overlay-backdrop')){overlayRoot.innerHTML='';return;}
  const target=event.target.closest('button');if(!target)return;
  if(target.dataset.tab){const tab=target.dataset.tab;openPage(tab,tab);return;}
  if(target.dataset.action){const action=target.dataset.action;if(action==='home')openPage('home','home');else if(['search'].includes(action))openSearch();else if(['history','downloads','profile','settings','about'].includes(action))openPage(action,activeTab);else if(action==='watchlist')openPage('watchlist','watchlist');return;}
  if(target.hasAttribute('data-overlay-close')){overlayRoot.innerHTML='';return;}
  if(target.dataset.open){openTitle(target.dataset.open);return;}
  if(target.dataset.play){playTitle(target.dataset.play);return;}
  if(target.dataset.save){saveTitle(target.dataset.save);return;}
  if(target.dataset.homeMode){homeMode=target.dataset.homeMode;render();return;}
  if(target.dataset.filter){movieFilter=target.dataset.filter;gridExpanded=false;render();return;}
  if(target.dataset.browse){const p=target.dataset.browse==='tv'?'tv':'movies';openPage(p,p);return;}
  if(target.hasAttribute('data-load-more')){gridExpanded=true;render();return;}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&overlayRoot.innerHTML)overlayRoot.innerHTML='';});
openPage('home','home');
loadCatalog();
