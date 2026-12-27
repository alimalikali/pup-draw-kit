import type { Point, Rect } from './geometry';
import { boundsOfPoints, center, inflate, mapPoint } from './geometry';

export type ShapeId = string;

export interface Style {
  readonly color: string;
  readonly width: number;
  readonly opacity: number;
}

interface ShapeBase {
  readonly id: ShapeId;
  readonly style: Style;
}

export interface StrokeShape extends ShapeBase {
  readonly kind: 'pen' | 'highlighter';
  readonly points: readonly Point[];
}

export interface BoxShape extends ShapeBase, Rect {
  readonly kind: 'rectangle' | 'ellipse' | 'diamond';
  /** Text in the middle of the shape. It wraps and shrinks to fit. */
  readonly label?: string;
}

export interface TextShape extends ShapeBase, Rect {
  readonly kind: 'text';
  readonly text: string;
  readonly fontSize: number;
}

/** A line end is either a fixed point or attached to another shape's outline. */
export type LineEnd = { readonly point: Point } | { readonly shapeId: ShapeId };

export interface LineShape extends ShapeBase {
  readonly kind: 'line' | 'arrow' | 'connector';
  readonly start: LineEnd;
  readonly end: LineEnd;
}

export type Shape = StrokeShape | BoxShape | TextShape | LineShape;
export type AttachableShape = BoxShape | TextShape;
export type ShapeLookup = (id: ShapeId) => Shape | undefined;

export const LINE_HEIGHT = 1.25;
export const fontSizeFor = (strokeWidth: number): number => 12 + strokeWidth * 4;

export const isLine = (shape: Shape): shape is LineShape =>
  shape.kind === 'line' || shape.kind === 'arrow' || shape.kind === 'connector';

export const isStroke = (shape: Shape): shape is StrokeShape =>
  shape.kind === 'pen' || shape.kind === 'highlighter';

export const isBox = (shape: Shape | undefined): shape is BoxShape =>
  isAttachable(shape) && shape.kind !== 'text';

export const isAttachable = (shape: Shape | undefined): shape is AttachableShape =>
  shape !== undefined && !isLine(shape) && !isStroke(shape);

export const isAttachedTo = (shape: Shape, ids: ReadonlySet<ShapeId>): boolean =>
  isLine(shape) && [shape.start, shape.end].some((end) => 'shapeId' in end && ids.has(end.shapeId));

const CONNECTOR_GAP = 4;

/** Where the ray from the centre of `shape` towards `target` leaves its outline. */
export function outlinePoint(shape: AttachableShape, target: Point): Point {
  const origin = center(shape);
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  if (dx === 0 && dy === 0) return origin;
  const halfW = shape.w / 2 + CONNECTOR_GAP;
  const halfH = shape.h / 2 + CONNECTOR_GAP;
  const nx = dx / halfW;
  const ny = dy / halfH;
  let scale: number;
  switch (shape.kind) {
    case 'ellipse':
      scale = 1 / Math.hypot(nx, ny);
      break;
    case 'diamond':
      scale = 1 / (Math.abs(nx) + Math.abs(ny));
      break;
    default:
      scale = 1 / Math.max(Math.abs(nx), Math.abs(ny));
  }
  return { x: origin.x + dx * scale, y: origin.y + dy * scale };
}

export interface Segment {
  readonly start: Point;
  readonly end: Point;
}

const ORIGIN: Point = { x: 0, y: 0 };

/** Turns line ends into points, following attached shapes to their current position. */
export function resolveLine(line: LineShape, lookup: ShapeLookup): Segment {
  const anchorOf = (end: LineEnd) => {
    if ('point' in end) return { point: end.point, shape: null };
    const shape = lookup(end.shapeId);
    return isAttachable(shape) ? { point: center(shape), shape } : { point: ORIGIN, shape: null };
  };
  const start = anchorOf(line.start);
  const end = anchorOf(line.end);
  return {
    start: start.shape ? outlinePoint(start.shape, end.point) : start.point,
    end: end.shape ? outlinePoint(end.shape, start.point) : end.point,
  };
}

/** Replaces attachments to `removed` shapes with the point where the line currently ends. */
export function detachLine(
  line: LineShape,
  removed: ReadonlySet<ShapeId>,
  lookup: ShapeLookup,
): LineShape {
  const segment = resolveLine(line, lookup);
  const detach = (end: LineEnd, point: Point): LineEnd =>
    'shapeId' in end && removed.has(end.shapeId) ? { point } : end;
  return {
    ...line,
    start: detach(line.start, segment.start),
    end: detach(line.end, segment.end),
  };
}

/** Geometric bounds, ignoring stroke width. */
export function shapeBounds(shape: Shape, lookup: ShapeLookup): Rect {
  if (isStroke(shape)) return boundsOfPoints(shape.points);
  if (isLine(shape)) {
    const { start, end } = resolveLine(shape, lookup);
    return boundsOfPoints([start, end]);
  }
  return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
}

export const visualBounds = (shape: Shape, lookup: ShapeLookup): Rect =>
  inflate(shapeBounds(shape, lookup), shape.style.width / 2);

/** The same shape without its label, for example while the label is being edited. */
export function withLabel(shape: BoxShape, label: string): BoxShape {
  const { id, kind, style, x, y, w, h } = shape;
  return { id, kind, style, x, y, w, h, ...(label !== '' && { label }) };
}

const mapEnd = (end: LineEnd, map: (p: Point) => Point): LineEnd =>
  'point' in end ? { point: map(end.point) } : end;

export function translateShape<T extends Shape>(shape: T, dx: number, dy: number): T;
export function translateShape(shape: Shape, dx: number, dy: number): Shape {
  const move = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  if (isStroke(shape)) return { ...shape, points: shape.points.map(move) };
  if (isLine(shape)) {
    return { ...shape, start: mapEnd(shape.start, move), end: mapEnd(shape.end, move) };
  }
  return { ...shape, x: shape.x + dx, y: shape.y + dy };
}

/** Scales a shape as part of a selection resized from `from` to `to`. `to` may be flipped. */
export function resizeShape(shape: Shape, from: Rect, to: Rect): Shape {
  const map = (p: Point): Point => mapPoint(p, from, to);
  if (isStroke(shape)) return { ...shape, points: shape.points.map(map) };
  if (isLine(shape)) {
    return { ...shape, start: mapEnd(shape.start, map), end: mapEnd(shape.end, map) };
  }
  const a = map(shape);
  const b = map({ x: shape.x + shape.w, y: shape.y + shape.h });
  const box = boundsOfPoints([a, b]);
  if (shape.kind !== 'text') return { ...shape, ...box };
  const fontSize = Math.max(8, shape.fontSize * (box.h / shape.h));
  const scale = fontSize / shape.fontSize;
  return { ...shape, x: box.x, y: box.y, fontSize, w: shape.w * scale, h: shape.h * scale };
}
