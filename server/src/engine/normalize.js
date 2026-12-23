/** Unified MoviesPro DTOs — provider-independent wire contract. */

export function normalizeTitle(raw, source) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id ?? raw.subjectId ?? raw.tmdb ?? raw.content_id;
  if (id == null) return null;
  const isTv = raw.media_type === 'tv' || raw.subject_type === 2 || Boolean(raw.season);
  return {
    id: String(id),
    source,
    type: isTv ? 'tv' : 'movie',
    title: raw.title || raw.name || raw.original_title || raw.original_name || 'Untitled',
    originalTitle: raw.original_title || raw.original_name || null,
    overview: raw.overview || raw.description || raw.synopsis || null,
    releaseDate: raw.release_date || raw.first_air_date || raw.publish_date || null,
    rating: Number(raw.vote_average ?? raw.rating ?? raw.score ?? 0) || 0,
    popularity: Number(raw.popularity ?? 0) || 0,
    poster: raw.poster_path
      ? `${raw._imageBase}/w500${raw.poster_path}`
      : raw.posterImageUrl || raw.posterImageThumbnail || raw.thumbnail_url || null,
    backdrop: raw.backdrop_path
      ? `${raw._imageBase}/original${raw.backdrop_path}`
      : raw.backdropImageUrl || raw.coverImageUrl || raw.heroImageUrl || null,
    genres: Array.isArray(raw.genres) ? raw.genres.map((g) => (typeof g === 'string' ? g : g.name)).filter(Boolean) : [],
    runtime: raw.runtime ?? raw.duration_in_seconds ?? null,
    seasons: raw.season ?? raw.number_of_seasons ?? null,
    episodes: raw.episode ?? raw.number_of_episodes ?? null,
    externalIds: {
      tmdb: raw.tmdb ?? (raw.media_type || raw.subject_type == null ? Number(id) || null : null),
      imdb: raw.imdb_id || null,
    },
    extras: raw._extras || undefined,
  };
}

export function normalizePage(items, source, page = 1) {
  const results = items.map((x) => normalizeTitle(x, source)).filter(Boolean);
  return { page, results, totalResults: results.length, source };
}

export function normalizeStream(s, provider) {
  return {
    provider,
    id: String(s.id || s.identifier || `${provider}:${s.url}`),
    url: s.url,
    type: s.type || inferType(s.url, s.mimeType),
    quality: normalizeQuality(s.quality ?? s.height ?? s.resolution),
    headers: s.headers || {},
    subtitles: Array.isArray(s.subtitles) ? s.subtitles.map(normalizeSubtitle).filter(Boolean) : [],
    drm: s.drm || null,
    sizeBytes: s.sizeBytes ?? s.size ?? null,
    rank: 0,
    healthy: true,
  };
}

export function inferType(url, mimeType) {
  const u = String(url || '').toLowerCase();
  const m = String(mimeType || '').toLowerCase();
  if (u.includes('.m3u8') || m.includes('mpegurl') || m.includes('hls')) return 'hls';
  if (u.includes('.mpd') || m.includes('dash')) return 'dash';
  if (u.includes('.mp4') || u.includes('.m4v') || m.includes('mp4')) return 'mp4';
  return 'unknown';
}

export function normalizeQuality(q) {
  if (q == null) return 'auto';
  const s = String(q).toLowerCase();
  const m = s.match(/(\d{3,4})p?/);
  if (m) return `${m[1]}p`;
  if (s.includes('4k') || s.includes('2160')) return '2160p';
  if (s.includes('uhd')) return '2160p';
  return s;
}

export function qualityScore(q) {
  const m = String(q || '').match(/(\d{3,4})/);
  return m ? Number(m[1]) : 0;
}

export function normalizeSubtitle(s) {
  if (!s || typeof s === 'string') return s ? { url: String(s), language: 'und', label: 'Unknown', format: inferSubFormat(String(s)) } : null;
  const url = s.url || s.src || s.uri;
  if (!url) return null;
  const lang = s.languageCode || s.lang || s.language || 'und';
  return {
    url,
    language: lang,
    label: s.languageName || s.label || lang,
    format: s.format || inferSubFormat(url),
    delayMs: s.delayMilliseconds ?? s.delayMs ?? 0,
    headers: s.requestHeaders || s.headers || {},
  };
}

function inferSubFormat(url) {
  const u = String(url).toLowerCase();
  if (u.includes('.vtt')) return 'vtt';
  if (u.includes('.srt')) return 'srt';
  if (u.includes('.ttml') || u.includes('.dfxp')) return 'ttml';
  return 'vtt';
}
