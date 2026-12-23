import { config } from '../config.js';
import { providerNotConfigured } from '../errors.js';
import { fetchJson } from '../utils/http.js';
import { normalizePage, normalizeTitle } from '../engine/normalize.js';

export const tmdbProvider = {
  id: 'tmdb',
  role: 'metadata',
  displayName: 'TMDB',
  capabilities: ['discover', 'trending', 'search', 'detail', 'images', 'recommendations', 'similar', 'videos', 'genres'],

  ready() {
    return config.tmdb.enabled && Boolean(config.tmdb.apiKey);
  },
  assertReady() {
    if (!this.ready()) {
      throw providerNotConfigured('TMDB', 'Set TMDB_API_KEY in server/.env (https://www.themoviedb.org/settings/api)');
    }
  },
  get(path, params = {}) {
    this.assertReady();
    const url = new URL(`${config.tmdb.baseUrl}${path}`);
    url.searchParams.set('api_key', config.tmdb.apiKey);
    url.searchParams.set('language', params.language || config.tmdb.language);
    for (const [k, v] of Object.entries(params)) {
      if (v != null && v !== '' && k !== 'language') url.searchParams.set(k, String(v));
    }
    return fetchJson(url.toString(), { label: 'TMDB' });
  },
  decorate(raw) {
    return { ...raw, _imageBase: config.tmdb.imageBase };
  },

  async trending({ mediaType = 'all', timeWindow = 'week', page = 1 } = {}) {
    const data = await this.get(`/trending/${mediaType}/${timeWindow}`, { page });
    return {
      ...normalizePage((data.results || []).map((r) => this.decorate(r)), 'tmdb', data.page || page),
      totalPages: data.total_pages || 1,
      totalResults: data.total_results ?? (data.results || []).length,
    };
  },
  async discover({ mediaType = 'movie', page = 1, sortBy, genreId, year, withRating } = {}) {
    const data = await this.get(`/discover/${mediaType}`, {
      page, sort_by: sortBy, with_genres: genreId, primary_release_year: year, 'vote_average.gte': withRating,
    });
    return {
      ...normalizePage((data.results || []).map((r) => this.decorate(r)), 'tmdb', data.page || page),
      totalPages: data.total_pages || 1,
      totalResults: data.total_results ?? (data.results || []).length,
    };
  },
  async search({ query, mediaType = 'multi', page = 1, includeAdult = false }) {
    if (!query) throw new Error('query is required');
    const data = await this.get(`/search/${mediaType}`, {
      query, page, include_adult: includeAdult ? 'true' : 'false',
    });
    return {
      ...normalizePage((data.results || []).map((r) => this.decorate(r)), 'tmdb', data.page || page),
      totalPages: data.total_pages || 1,
      totalResults: data.total_results ?? (data.results || []).length,
    };
  },
  async detail({ id, mediaType = 'movie', append = 'videos,images,recommendations,similar,credits,external_ids' }) {
    const data = await this.get(`/${mediaType}/${encodeURIComponent(id)}`, { append_to_response: append });
    const title = normalizeTitle(this.decorate({ ...data, media_type: mediaType }), 'tmdb');
    return {
      ...title,
      tagline: data.tagline || null,
      status: data.status || null,
      images: data.images || null,
      videos: (data.videos?.results || []).map((v) => ({
        id: v.id, name: v.name, key: v.key, site: v.site, type: v.type, official: v.official,
      })),
      credits: data.credits || null,
      recommendations: normalizePage((data.recommendations?.results || []).map((r) => this.decorate({ ...r, media_type: mediaType })), 'tmdb'),
      similar: normalizePage((data.similar?.results || []).map((r) => this.decorate({ ...r, media_type: mediaType })), 'tmdb'),
    };
  },
  async recommendations({ id, mediaType = 'movie', page = 1 }) {
    const data = await this.get(`/${mediaType}/${encodeURIComponent(id)}/recommendations`, { page });
    return { ...normalizePage((data.results || []).map((r) => this.decorate(r)), 'tmdb', data.page || page), totalPages: data.total_pages || 1 };
  },
  async genres({ mediaType = 'movie' }) {
    const data = await this.get(`/genre/${mediaType}/list`);
    return { genres: data.genres || [] };
  },
};
