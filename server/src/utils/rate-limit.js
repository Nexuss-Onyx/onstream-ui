export function createRateLimiter({ limit = 60, windowMs = 60_000, key = (req) => req.ip || 'unknown' } = {}) {
  const buckets = new Map();
  const maxKeys = 10_000;

  return (req, res, next) => {
    const now = Date.now();
    const identifier = String(key(req));
    let bucket = buckets.get(identifier);
    if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + windowMs };
    bucket.count += 1;
    buckets.set(identifier, bucket);

    if (buckets.size > maxKeys) {
      for (const [entryKey, entry] of buckets) {
        if (entry.resetAt <= now) buckets.delete(entryKey);
        if (buckets.size <= maxKeys) break;
      }
      if (buckets.size > maxKeys) buckets.delete(buckets.keys().next().value);
    }

    const remaining = Math.max(0, limit - bucket.count);
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
    if (bucket.count > limit) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests; retry after the indicated delay.' } });
    }
    next();
  };
}
