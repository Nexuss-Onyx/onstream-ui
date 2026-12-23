/**
 * TTL cache with single-flight de-duplication so concurrent identical requests
 * trigger exactly one upstream call.
 * Uses a plain Map (no background timers) so the process can exit cleanly.
 */
export function createCache({ ttlSeconds = 300, max = 2000 } = {}) {
  const store = new Map(); // key -> { value, expiresAt }
  const inflight = new Map();

  function prune() {
    const now = Date.now();
    for (const [k, v] of store) if (v.expiresAt <= now) store.delete(k);
    while (store.size > max) store.delete(store.keys().next().value);
  }

  async function getOrSet(key, ttlMs, producer) {
    const now = Date.now();
    const cached = store.get(key);
    if (cached && cached.expiresAt > now) return { value: cached.value, cacheHit: true };
    if (cached) store.delete(key);
    if (inflight.has(key)) return inflight.get(key);

    const promise = (async () => {
      try {
        const value = await producer();
        if (value !== undefined) {
          store.set(key, { value, expiresAt: Date.now() + (ttlMs || ttlSeconds * 1000) });
          prune();
        }
        return { value, cacheHit: false };
      } finally {
        inflight.delete(key);
      }
    })();
    inflight.set(key, promise);
    return promise;
  }

  return {
    getOrSet,
    invalidate(prefix) {
      for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
    },
    clear() {
      store.clear();
    },
    stats() {
      prune();
      return { entries: store.size, inflight: inflight.size };
    },
  };
}
