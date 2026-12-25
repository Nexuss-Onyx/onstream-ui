import { tmdbProvider } from './tmdb.js';
import { upstreamProvider } from './upstream.js';

export { tmdbProvider, upstreamProvider };

export const providers = [tmdbProvider, upstreamProvider];

export function getProvider(id) {
  const p = providers.find((x) => x.id === id);
  if (!p) return null;
  return p;
}

export function catalogProviders() {
  return providers.filter((p) => p.ready() && p.role.includes('metadata'));
}

export function playbackProviders() {
  return upstreamProvider.ready() ? [upstreamProvider] : [];
}

export function providerInventory() {
  return providers.map((p) => ({
    id: p.id,
    displayName: p.displayName,
    role: p.role,
    capabilities: p.capabilities,
    ready: p.ready(),
    ...(p.id === upstreamProvider.id ? { configuredPaths: upstreamProvider.configuredPaths() } : {}),
  }));
}
