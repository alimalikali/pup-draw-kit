import type { Point } from './geometry';
import { center, containsPoint, distanceToPolyline, distanceToSegment, inflate } from './geometry';
import type { AttachableShape, BoxShape, Shape, ShapeLookup } from './shapes';
import { isAttachable, isLine, isStroke, resolveLine, visualBounds } from './shapes';

const ELLIPSE_SEGMENTS = 48;

export function boxOutline(shape: BoxShape): Point[] {
  const { x, y, w, h } = shape;
  const c = center(shape);
  switch (shape.kind) {
    case 'rectangle':
      return [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
        { x, y },
      ];
    case 'diamond':
      return [
        { x: c.x, y },
        { x: x + w, y: c.y },
        { x: c.x, y: y + h },
        { x, y: c.y },
        { x: c.x, y },
      ];
    case 'ellipse':
      return Array.from({ length: ELLIPSE_SEGMENTS + 1 }, (_, i) => {
        const angle = (i / ELLIPSE_SEGMENTS) * Math.PI * 2;
        return { x: c.x + (Math.cos(angle) * w) / 2, y: c.y + (Math.sin(angle) * h) / 2 };
      });
  }
}

/** True when `p` touches the visible ink of a shape. Text counts as solid. */
export function hitsInk(shape: Shape, p: Point, tolerance: number, lookup: ShapeLookup): boolean {
  if (!containsPoint(inflate(visualBounds(shape, lookup), tolerance), p)) return false;
  if (shape.kind === 'text') return true;
  const reach = shape.style.width / 2 + tolerance;
  if (isStroke(shape)) return distanceToPolyline(p, shape.points) <= reach;
  if (isLine(shape)) {
    const { start, end } = resolveLine(shape, lookup);
    return distanceToSegment(p, start, end) <= reach;
  }
  return distanceToPolyline(p, boxOutline(shape)) <= reach;
}

export function hitsInterior(shape: AttachableShape, p: Point): boolean {
  if (!containsPoint(shape, p)) return false;
  const c = center(shape);
  const nx = Math.abs(p.x - c.x) / (shape.w / 2 || 1);
  const ny = Math.abs(p.y - c.y) / (shape.h / 2 || 1);
  if (shape.kind === 'ellipse') return Math.hypot(nx, ny) <= 1;
  if (shape.kind === 'diamond') return nx + ny <= 1;
  return true;
}

const smallestContaining = (shapes: readonly Shape[], p: Point): AttachableShape | undefined =>
  shapes
    .filter(isAttachable)
    .filter((shape) => hitsInterior(shape, p))
    .reduce<AttachableShape | undefined>(
      (best, shape) => (best && best.w * best.h < shape.w * shape.h ? best : shape),
      undefined,
    );

/** Ink wins over interiors, so a large box never blocks the shapes drawn inside it. */
export const pickShape = (
  shapes: readonly Shape[],
  p: Point,
  tolerance: number,
  lookup: ShapeLookup,
): Shape | undefined =>
  shapes.findLast((shape) => hitsInk(shape, p, tolerance, lookup)) ?? smallestContaining(shapes, p);

export const pickAttachable = (
  shapes: readonly Shape[],
  p: Point,
  tolerance: number,
  lookup: ShapeLookup,
): AttachableShape | undefined =>
  shapes.filter(isAttachable).findLast((shape) => hitsInk(shape, p, tolerance, lookup)) ??
  smallestContaining(shapes, p);
