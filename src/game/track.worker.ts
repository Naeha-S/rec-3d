import { buildTrack, type Track } from './track';
import type { PathGraph } from '../logic/route';
import type { CampusPathField } from './world';

export interface TrackBakeRequest {
  graph: PathGraph;
  pathField: CampusPathField;
  routes: { id: string; nodeIndices: number[] }[];
}

export type TrackBakeResponse =
  | { type: 'progress'; completed: number; total: number; routeId: string }
  | { type: 'complete'; tracks: Record<string, Track> }
  | { type: 'error'; message: string };

self.addEventListener('message', (event: MessageEvent<TrackBakeRequest>) => {
  const { graph, pathField, routes } = event.data;
  try {
    const tracks: Record<string, Track> = {};
    for (let index = 0; index < routes.length; index += 1) {
      const route = routes[index];
      tracks[route.id] = buildTrack(route.nodeIndices, graph, pathField, route.id);
      self.postMessage({
        type: 'progress',
        completed: index + 1,
        total: routes.length,
        routeId: route.id,
      } satisfies TrackBakeResponse);
    }
    self.postMessage({ type: 'complete', tracks } satisfies TrackBakeResponse);
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    } satisfies TrackBakeResponse);
  }
});
