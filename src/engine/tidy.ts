import type { Point, Rect } from './geometry';
import { boundsOfPoints, center, distance, distanceToSegment } from './geometry';

export type TidyResult =
  | { readonly kind: 'line'; readonly start: Point; readonly end: Point }
  | { readonly kind: 'rectangle' | 'ellipse' | 'diamond'; readonly bounds: Rect };

const MIN_LENGTH = 24;
const MIN_SIDE = 14;
const SAMPLES = 64;
/** A line may wander by this share of its length. */
const LINE_WOBBLE = 0.05;
/** A loop counts as closed when its ends are this close, as a share of its diagonal. */
const CLOSING_GAP = 0.25;
const MAX_ERROR = 0.11;
/** Flat loops are hard to draw evenly, so a few pixels of wobble are always fine. */
const MAX_WOBBLE = 4;
const LEVEL_ANGLE = (4 * Math.PI) / 180;

/** Points at equal distances, so that pauses in the movement don't count more. */
function resample(points: readonly Point[], length: number): Point[] {
  const step = length / SAMPLES;
  const result: Point[] = [];
  let untilNext = 0;
  points.slice(1).forEach((to, i) => {
    const from = points[i] ?? to;
    const span = distance(from, to);
    let along = untilNext;
    for (; along < span; along += step) {
      const t = along / span;
      result.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
    }
    untilNext = along - span;
  });
  return result;
}

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Makes a line that is almost level or upright exactly so. */
function levelled(start: Point, end: Point): Point {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const quarter = Math.round(angle / (Math.PI / 2));
  if (Math.abs(angle - quarter * (Math.PI / 2)) > LEVEL_ANGLE) return end;
  return quarter % 2 === 0 ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
}

/** The clean shape that a rough stroke was meant to be, or null when that isn't clear. */
export function tidyStroke(points: readonly Point[]): TidyResult | null {
  const [start] = points;
  const end = points.at(-1);
  if (!start || !end) return null;
  const length = points.slice(1).reduce((sum, p, i) => sum + distance(points[i] ?? p, p), 0);
  if (length < MIN_LENGTH) return null;

  const chord = distance(start, end);
  const wobble = Math.max(...points.map((p) => distanceToSegment(p, start, end)));
  if (chord > length * 0.9 && wobble <= Math.max(MAX_WOBBLE, chord * LINE_WOBBLE)) {
    return { kind: 'line', start, end: levelled(start, end) };
  }

  const bounds = boundsOfPoints(points);
  if (Math.min(bounds.w, bounds.h) < MIN_SIDE) return null;
  if (chord > Math.hypot(bounds.w, bounds.h) * CLOSING_GAP) return null;
  const c = center(bounds);
  const normalised = resample(points, length).map(({ x, y }) => ({
    x: Math.abs(x - c.x) / (bounds.w / 2),
    y: Math.abs(y - c.y) / (bounds.h / 2),
  }));
  // Each outline is the unit circle of a different norm.
  const errorOf = (norm: (p: Point) => number): number =>
    mean(normalised.map((p) => Math.abs(norm(p) - 1)));
  const candidates = [
    { kind: 'ellipse' as const, error: errorOf(({ x, y }) => Math.hypot(x, y)) },
    { kind: 'rectangle' as const, error: errorOf(({ x, y }) => Math.max(x, y)) },
    { kind: 'diamond' as const, error: errorOf(({ x, y }) => x + y) },
  ];
  const best = candidates.reduce((a, b) => (b.error < a.error ? b : a));
  const allowed = Math.max(MAX_ERROR, MAX_WOBBLE / (Math.min(bounds.w, bounds.h) / 2));
  return best.error <= allowed ? { kind: best.kind, bounds } : null;
}
