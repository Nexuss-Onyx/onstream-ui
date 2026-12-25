export class AppError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message, details) => new AppError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Authentication required') =>
  new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Forbidden') => new AppError(403, 'FORBIDDEN', message);
export const authNotConfigured = (message = 'Authentication is not configured') =>
  new AppError(503, 'AUTH_NOT_CONFIGURED', message);
export const notFound = (message = 'Not found') => new AppError(404, 'NOT_FOUND', message);
export const providerNotConfigured = (provider, how) =>
  new AppError(503, 'PROVIDER_NOT_CONFIGURED', `${provider} is not configured`, { how });
export const upstreamError = (provider, status, message) =>
  new AppError(502, 'UPSTREAM_ERROR', `${provider} upstream failed (${status})`, { message });

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Payload too large' } });
  }
  console.error('[moviespro] unhandled', err);
  return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
}
