import { gameOrigins, gameRoutes } from '../apps/server/src/network/game-routes';
import { responses } from './timeline-fixture';

const samples = new Map(
  [...responses.values()]
    .filter((r) => r.value !== undefined)
    .map((r) => [gameOrigins[r.service as keyof typeof gameOrigins] + r.path, r.value]),
);
for (const [route, source] of [
  [gameRoutes.mapData, gameRoutes.maps],
  [gameRoutes.altSpecs, gameRoutes.specs],
  [gameRoutes.board, gameRoutes.top],
  [gameRoutes.ratings, gameRoutes.top],
  [gameRoutes.individual, gameRoutes.top],
] as const)
  samples.set(gameOrigins.official + route.path, responses.get(source.key)!.value);

export function availableHealthResponse(url: string, batrace: unknown) {
  if (url.endsWith('.replay.zip')) return new Response(null);
  return Response.json(samples.get(url) ?? batrace);
}
