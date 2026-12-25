export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Size {
  readonly w: number;
  readonly h: number;
}

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

export const rectFromPoints = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});

export const inflate = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + by * 2,
  h: r.h + by * 2,
});

export const containsPoint = (r: Rect, p: Point): boolean =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export const containsRect = (outer: Rect, inner: Rect): boolean =>
  containsPoint(outer, inner) &&
  containsPoint(outer, { x: inner.x + inner.w, y: inner.y + inner.h });

export function boundsOfPoints(points: readonly Point[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return points.length === 0
    ? { x: 0, y: 0, w: 0, h: 0 }
    : { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export const unionRects = (rects: readonly Rect[]): Rect | null =>
  rects.length === 0
    ? null
    : boundsOfPoints(rects.flatMap((r) => [r, { x: r.x + r.w, y: r.y + r.h }]));

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export function distanceToPolyline(p: Point, points: readonly Point[]): number {
  const [first] = points;
  if (!first) return Infinity;
  let best = distance(p, first);
  let previous = first;
  for (const next of points) {
    best = Math.min(best, distanceToSegment(p, previous, next));
    previous = next;
  }
  return best;
}

/** Maps a point from one rectangle's space to another. Flat axes are only translated. */
export const mapPoint = (p: Point, from: Rect, to: Rect): Point => ({
  x: to.x + (from.w === 0 ? p.x - from.x : ((p.x - from.x) / from.w) * to.w),
  y: to.y + (from.h === 0 ? p.y - from.y : ((p.y - from.y) / from.h) * to.h),
});

/** Moves `p` onto the nearest 45 degree ray from `origin`. */
export function snapAngle(origin: Point, p: Point): Point {
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(p.y - origin.y, p.x - origin.x) / step) * step;
  const length = distance(origin, p);
  return { x: origin.x + Math.cos(angle) * length, y: origin.y + Math.sin(angle) * length };
}

/** Moves `p` so that the rectangle from `origin` to `p` is a square. */
export function snapSquare(origin: Point, p: Point): Point {
  const side = Math.max(Math.abs(p.x - origin.x), Math.abs(p.y - origin.y));
  return {
    x: origin.x + side * (p.x < origin.x ? -1 : 1),
    y: origin.y + side * (p.y < origin.y ? -1 : 1),
  };
}
