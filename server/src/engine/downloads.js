import crypto from 'node:crypto';
import { config } from '../config.js';
import { assertAllowed } from '../utils/url.js';
import { badRequest, notFound } from '../errors.js';

const jobs = new Map();

export function createJob({ url, filename, headers = {} }) {
  assertAllowed(url, config.downloadAllowedHosts.length ? config.downloadAllowedHosts : config.proxyAllowedHosts, 'Download');
  const id = crypto.randomUUID();
  const job = {
    id,
    url,
    filename: filename || `download-${id.slice(0, 8)}`,
    headers,
    status: 'queued',
    bytesDownloaded: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  jobs.set(id, job);
  return job;
}

export function getJob(id) {
  const job = jobs.get(id);
  if (!job) throw notFound('Download job not found');
  return job;
}

export function listJobs() {
  return [...jobs.values()];
}

export function setJobStatus(id, status, extra = {}) {
  const job = getJob(id);
  Object.assign(job, extra, { status, updatedAt: new Date().toISOString() });
  return job;
}

/**
 * Stream an authorized media URL with full HTTP Range passthrough so clients
 * get fast seeking, parallel chunk downloads and resume.
 */
export async function pipeMedia(req, res, rawUrl, extraHeaders = {}) {
  assertAllowed(rawUrl, config.proxyAllowedHosts, 'Media');
  const upstreamHeaders = { ...extraHeaders };
  const range = req.headers.range;
  if (range) upstreamHeaders.range = range;
  if (req.headers['if-none-match']) upstreamHeaders['if-none-match'] = req.headers['if-none-match'];

  const upstream = await fetch(rawUrl, {
    method: req.method === 'HEAD' ? 'HEAD' : 'GET',
    headers: upstreamHeaders,
    signal: req.signal || AbortSignal.timeout(config.requestTimeoutMs * 6),
  });

  res.status(upstream.status);
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control']) {
    const v = upstream.headers.get(h);
    if (v) res.setHeader(h, v);
  }
  res.setHeader('x-content-type-options', 'nosniff');
  if (!upstream.body || req.method === 'HEAD') return upstream.body ? res.end() : res.end();

  const reader = upstream.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }
    res.end();
  } catch (err) {
    if (!res.writableEnded) res.destroy(err);
  } finally {
    reader.releaseLock();
  }
}

export function validateHttpMethod(method) {
  if (!['GET', 'HEAD'].includes(method)) throw badRequest('Method not allowed');
}
