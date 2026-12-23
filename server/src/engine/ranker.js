import { qualityScore } from './normalize.js';

const TYPE_SCORE = { hls: 100, dash: 90, mp4: 70, unknown: 0 };

/**
 * Deterministic stream ranking: format reliability > resolution > subtitle
 * availability > header simplicity > historical provider health.
 */
export function rankStreams(streams, { preferredQuality = null, health = {} } = {}) {
  const target = preferredQuality ? qualityScore(preferredQuality) : 0;
  return streams
    .map((s, index) => {
      const q = qualityScore(s.quality);
      const providerHealth = health[s.provider] ?? 1;
      const score =
        (TYPE_SCORE[s.type] || 0) +
        (target ? (q === target ? 250 : Math.max(0, 120 - Math.abs(q - target) / 4)) : q / 2) +
        (s.subtitles?.length ? 20 : 0) +
        Object.keys(s.headers || {}).length * -2 +
        providerHealth * 30 -
        index * 0.01;
      return { ...s, rank: Number(score.toFixed(2)), healthy: providerHealth > 0.2 };
    })
    .sort((a, b) => b.rank - a.rank);
}
