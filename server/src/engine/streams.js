import { config } from '../config.js';
import { playbackProviders, upstreamProvider } from '../providers/index.js';
import { streamsFromUpstream } from '../providers/upstream.js';
import { rankStreams } from './ranker.js';
import { normalizeSubtitle } from './normalize.js';
import { badRequest, notFound, providerNotConfigured } from '../errors.js';

const health = Object.create(null);

export function healthSnapshot() {
  return { ...health };
}
export function recordHealth(provider, ok) {
  const cur = health[provider] ?? 1;
  health[provider] = ok ? Math.min(1, cur + 0.2) : Math.max(0, cur - 0.35);
}

/**
 * Resolve playback candidates for a title.
 * Order: authorized upstream play-info -> upstream resource fallback.
 * Every returned URL is subject to PROXY_ALLOWED_HOSTS when proxied.
 */
export async function resolveStreams({ id, provider = null, season, episode, quality, purpose = 'playback', clientProfile }) {
  if (!id) throw badRequest('id is required');
  const hasOperatorUpstream = config.upstream.enabled && config.upstream.baseUrls.length > 0;
  const hasRuntimeConfig = hasOperatorUpstream ? false : await upstreamProvider.ensureReady();
  const candidates = [];
  const active = playbackProviders();
  if (active.length === 0) {
    throw providerNotConfigured('playback', 'The server has no authorized runtime config or operator-configured play-info/resource provider');
  }
  const selected = provider ? active.find((p) => p.id === provider) : active[0];
  if (!selected) throw notFound(`Playback provider '${provider}' not configured`);

  if (config.upstream.catalogPaths.playInfo || hasRuntimeConfig) {
    try {
      const info = await upstreamProvider.playInfo({ id, season, episode, clientProfile });
      candidates.push(...streamsFromUpstream(info, selected.id));
      const inlineSubs = info?.captions || info?.subtitles || info?.ext_captions || [];
      if (inlineSubs.length && candidates.length) {
        const subs = inlineSubs.map(normalizeSubtitle).filter(Boolean);
        candidates[0].subtitles = [...subs, ...candidates[0].subtitles];
      }
      recordHealth(selected.id, true);
    } catch (err) {
      recordHealth(selected.id, false);
      if (candidates.length === 0 && !config.upstream.catalogPaths.resource && !hasRuntimeConfig) throw err;
    }
  }

  if (!candidates.length && (config.upstream.catalogPaths.resource || hasRuntimeConfig)) {
    try {
      const res = await upstreamProvider.resource({ id, season, episode, resolution: quality, clientProfile });
      candidates.push(...streamsFromUpstream(res, selected.id));
      const subs = res?.captions || res?.ext_captions || [];
      if (subs.length && candidates.length) {
        candidates[0].subtitles = [...subs.map(normalizeSubtitle).filter(Boolean), ...candidates[0].subtitles];
      }
      recordHealth(selected.id, true);
    } catch (err) {
      recordHealth(selected.id, false);
      throw err;
    }
  }

  if (!candidates.length) throw notFound('No streams returned by upstream provider');

  const ranked = rankStreams(candidates, { preferredQuality: quality, health });
  const deduped = [];
  const seen = new Set();
  for (const s of ranked) {
    const key = `${s.url}|${s.quality}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(s);
    }
  }
  return {
    id: String(id),
    provider: selected.id,
    purpose,
    season: season ?? null,
    episode: episode ?? null,
    preferredQuality: quality || null,
    best: deduped[0],
    streams: deduped,
    proxyUrl: config.proxyEnabled ? (s) => `/api/media/proxy?url=${encodeURIComponent(s.url)}` : null,
  };
}

export async function resolveSubtitles({ id, streamId, resourceId, season, episode, provider, clientProfile }) {
  const hasOperatorUpstream = config.upstream.enabled && config.upstream.baseUrls.length > 0;
  const hasRuntimeConfig = hasOperatorUpstream ? false : await upstreamProvider.ensureReady();
  if (!config.upstream.catalogPaths.captions && !hasRuntimeConfig) {
    throw providerNotConfigured('captions', 'The runtime config has not supplied an authorized captions connection');
  }
  const tracks = await upstreamProvider.captions({ id, streamId, resourceId, season, episode, clientProfile });
  return { id: String(id), provider: provider || upstreamProvider.id, tracks };
}
