import type { EphemeralStroke } from './ephemeral';
import type { Point, Rect } from './geometry';
import { boxOutline } from './hitTest';
import type { LabelLayout } from './label';
import { layoutLabel } from './label';
import type { Handle } from './selection';
import { HANDLE_RADIUS } from './selection';
import type { BoxShape, Segment, Shape, ShapeLookup } from './shapes';
import { isBox, isLine, isStroke, LINE_HEIGHT, resolveLine } from './shapes';

/** The part of the Canvas 2D API the engine draws with. A real 2D context satisfies it. */
export interface Surface {
  globalAlpha: number;
  lineWidth: number;
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'bevel' | 'miter' | 'round';
  strokeStyle: unknown;
  fillStyle: unknown;
  font: string;
  textBaseline: 'top' | 'hanging' | 'middle' | 'alphabetic' | 'ideographic' | 'bottom';
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  ellipse(
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    start: number,
    end: number,
  ): void;
  stroke(): void;
  fill(): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { readonly width: number };
  setLineDash(segments: number[]): void;
}

const FULL_TURN = Math.PI * 2;
const ACCENT = '#f2762e';

export const FONT_FAMILY = 'system-ui, "Segoe UI", Ubuntu, Cantarell, sans-serif';
export const fontOf = (fontSize: number): string => `500 ${fontSize}px ${FONT_FAMILY}`;

function dot(surface: Surface, p: Point, radius: number): void {
  surface.beginPath();
  surface.arc(p.x, p.y, radius, 0, FULL_TURN);
  surface.fill();
}

/** Strokes a smooth curve through the midpoints of the captured points. */
function smoothPath(surface: Surface, points: readonly Point[]): void {
  const [first, ...rest] = points;
  const last = rest.at(-1);
  if (!first || !last) return;
  surface.beginPath();
  surface.moveTo(first.x, first.y);
  let previous = first;
  for (const p of rest) {
    surface.quadraticCurveTo(
      previous.x,
      previous.y,
      (previous.x + p.x) / 2,
      (previous.y + p.y) / 2,
    );
    previous = p;
  }
  surface.lineTo(last.x, last.y);
  surface.stroke();
}

function drawStroke(surface: Surface, points: readonly Point[], width: number): void {
  const [first] = points;
  if (points.length === 1 && first) dot(surface, first, width / 2);
  else smoothPath(surface, points);
}

function drawLine(surface: Surface, { start, end }: Segment, width: number, head: boolean): void {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const headSize = head ? Math.min(length, 8 + width * 2.5) : 0;
  // Stop short of the tip so that a thick line doesn't poke through the arrowhead.
  const shaft = length - headSize * 0.8;
  surface.beginPath();
  surface.moveTo(start.x, start.y);
  surface.lineTo(start.x + Math.cos(angle) * shaft, start.y + Math.sin(angle) * shaft);
  surface.stroke();
  if (!head || length === 0) return;
  const wing = (turn: number): Point => ({
    x: end.x - Math.cos(angle + turn) * headSize,
    y: end.y - Math.sin(angle + turn) * headSize,
  });
  const left = wing(0.45);
  const right = wing(-0.45);
  surface.beginPath();
  surface.moveTo(end.x, end.y);
  surface.lineTo(left.x, left.y);
  surface.lineTo(right.x, right.y);
  surface.closePath();
  surface.fill();
}

/** Shapes never change in place, so a layout stays valid for as long as its shape exists. */
const layouts = new WeakMap<BoxShape, LabelLayout>();

function drawLabel(surface: Surface, shape: BoxShape, label: string): void {
  let layout = layouts.get(shape);
  if (!layout) {
    layout = layoutLabel(shape, label, (text, fontSize) => {
      surface.font = fontOf(fontSize);
      return surface.measureText(text).width;
    });
    layouts.set(shape, layout);
  }
  const { lines, fontSize, area } = layout;
  const lineHeight = fontSize * LINE_HEIGHT;
  const top = area.y + (area.h - lines.length * lineHeight) / 2;
  surface.font = fontOf(fontSize);
  surface.textBaseline = 'middle';
  lines.forEach((line, i) => {
    const x = area.x + (area.w - surface.measureText(line).width) / 2;
    surface.fillText(line, x, top + (i + 0.5) * lineHeight);
  });
}

export function drawShape(surface: Surface, shape: Shape, lookup: ShapeLookup): void {
  const { color, width, opacity } = shape.style;
  surface.save();
  surface.globalAlpha = opacity;
  surface.strokeStyle = color;
  surface.fillStyle = color;
  surface.lineWidth = width;
  surface.lineCap = 'round';
  surface.lineJoin = 'round';
  if (isStroke(shape)) {
    drawStroke(surface, shape.points, width);
  } else if (isLine(shape)) {
    drawLine(surface, resolveLine(shape, lookup), width, shape.kind !== 'line');
  } else if (shape.kind === 'text') {
    surface.font = fontOf(shape.fontSize);
    surface.textBaseline = 'top';
    shape.text.split('\n').forEach((line, i) => {
      surface.fillText(line, shape.x, shape.y + i * shape.fontSize * LINE_HEIGHT);
    });
  } else if (shape.kind === 'ellipse') {
    surface.beginPath();
    surface.ellipse(
      shape.x + shape.w / 2,
      shape.y + shape.h / 2,
      shape.w / 2,
      shape.h / 2,
      0,
      0,
      FULL_TURN,
    );
    surface.stroke();
  } else {
    const [first, ...rest] = boxOutline(shape);
    surface.beginPath();
    if (first) surface.moveTo(first.x, first.y);
    for (const p of rest.slice(0, -1)) surface.lineTo(p.x, p.y);
    surface.closePath();
    surface.stroke();
  }
  if (isBox(shape) && shape.label) drawLabel(surface, shape, shape.label);
  surface.restore();
}

export function drawEphemeral(surface: Surface, strokes: readonly EphemeralStroke[]): void {
  for (const { kind, style, points, opacity } of strokes) {
    surface.save();
    surface.strokeStyle = style.color;
    surface.fillStyle = style.color;
    surface.lineCap = 'round';
    surface.lineJoin = 'round';
    if (kind === 'fade') {
      surface.globalAlpha = style.opacity * opacity;
      surface.lineWidth = style.width;
      drawStroke(surface, points, style.width);
    } else {
      // A comet tail: thin and faint at the oldest point, full width at the cursor.
      points.slice(1).forEach((p, i) => {
        const from = points[i] ?? p;
        const progress = (i + 1) / points.length;
        surface.globalAlpha = progress * 0.8;
        surface.lineWidth = 1 + progress * 7;
        surface.beginPath();
        surface.moveTo(from.x, from.y);
        surface.lineTo(p.x, p.y);
        surface.stroke();
      });
    }
    surface.restore();
  }
}

export function drawLaserDot(surface: Surface, p: Point, color: string): void {
  surface.save();
  surface.fillStyle = color;
  surface.globalAlpha = 0.25;
  dot(surface, p, 11);
  surface.globalAlpha = 1;
  dot(surface, p, 5);
  surface.fillStyle = '#ffffff';
  dot(surface, p, 2);
  surface.restore();
}

export interface Adornments {
  readonly selection: Rect | null;
  readonly handles: readonly Handle[];
  readonly marquee: Rect | null;
  readonly attachTarget: Rect | null;
}

export function drawAdornments(surface: Surface, adornments: Adornments): void {
  const { selection, handles, marquee, attachTarget } = adornments;
  surface.save();
  surface.globalAlpha = 1;
  surface.strokeStyle = ACCENT;
  surface.lineWidth = 1.5;
  surface.setLineDash([5, 4]);
  for (const r of [selection, marquee]) if (r) surface.strokeRect(r.x, r.y, r.w, r.h);
  surface.setLineDash([]);
  if (attachTarget) {
    surface.lineWidth = 3;
    surface.strokeRect(attachTarget.x, attachTarget.y, attachTarget.w, attachTarget.h);
    surface.lineWidth = 1.5;
  }
  surface.fillStyle = '#ffffff';
  for (const { point } of handles) {
    dot(surface, point, HANDLE_RADIUS);
    surface.stroke();
  }
  surface.restore();
}
