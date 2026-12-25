import type { Point, Rect } from './geometry';
import { distance } from './geometry';

export type BoxHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type HandleId = BoxHandle | 'start' | 'end';

export interface Handle {
  readonly id: HandleId;
  readonly point: Point;
}

export const HANDLE_RADIUS = 5;
const HANDLE_REACH = 10;

export function boxHandles(r: Rect): Handle[] {
  const midX = r.x + r.w / 2;
  const midY = r.y + r.h / 2;
  const right = r.x + r.w;
  const bottom = r.y + r.h;
  return [
    { id: 'nw', point: { x: r.x, y: r.y } },
    { id: 'n', point: { x: midX, y: r.y } },
    { id: 'ne', point: { x: right, y: r.y } },
    { id: 'e', point: { x: right, y: midY } },
    { id: 'se', point: { x: right, y: bottom } },
    { id: 's', point: { x: midX, y: bottom } },
    { id: 'sw', point: { x: r.x, y: bottom } },
    { id: 'w', point: { x: r.x, y: midY } },
  ];
}

export const pickHandle = (handles: readonly Handle[], p: Point): Handle | undefined =>
  handles.findLast((handle) => distance(handle.point, p) <= HANDLE_REACH);

/** The rectangle after dragging a handle. Width and height turn negative when it flips. */
export function resizeBox(r: Rect, handle: BoxHandle, dx: number, dy: number, keepRatio: boolean) {
  const west = handle.includes('w');
  const north = handle.includes('n');
  const east = handle.includes('e');
  const south = handle.includes('s');
  let w = r.w + (east ? dx : west ? -dx : 0);
  let h = r.h + (south ? dy : north ? -dy : 0);
  if (keepRatio && r.w > 0 && r.h > 0) {
    const horizontal = east || west;
    const vertical = north || south;
    const scale =
      horizontal && vertical ? Math.max(w / r.w, h / r.h) : horizontal ? w / r.w : h / r.h;
    w = r.w * scale;
    h = r.h * scale;
  }
  return { x: west ? r.x + r.w - w : r.x, y: north ? r.y + r.h - h : r.y, w, h };
}
