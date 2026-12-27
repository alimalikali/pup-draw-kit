import type { Point, Rect, Size } from '../engine';
import type { Orientation, PopoverSide } from '../shared/model';

const MARGIN = 24;

export const defaultPosition = (area: Rect, size: Size): Point => ({
  x: Math.round(area.x + (area.w - size.w) / 2),
  y: Math.round(area.y + area.h - size.h - MARGIN),
});

/** The middle of the nearest side for a vertical bar, and of the top or bottom for a horizontal one. */
export function edgePosition(from: Rect, area: Rect, size: Size, orientation: Orientation): Point {
  const isPastMiddle = popoverSide(from, area, orientation) === 'before';
  if (orientation === 'horizontal') {
    const bottom = defaultPosition(area, size);
    return isPastMiddle ? bottom : { x: bottom.x, y: Math.round(area.y + MARGIN) };
  }
  return {
    x: Math.round(isPastMiddle ? area.x + area.w - size.w - MARGIN : area.x + MARGIN),
    y: Math.round(area.y + (area.h - size.h) / 2),
  };
}

export const keepInside = (bounds: Rect, area: Rect): Rect => ({
  ...bounds,
  x: Math.round(Math.max(area.x, Math.min(bounds.x, area.x + area.w - bounds.w))),
  y: Math.round(Math.max(area.y, Math.min(bounds.y, area.y + area.h - bounds.h))),
});

/** Popovers open towards the middle of the screen, where there is room for them. */
export function popoverSide(bounds: Rect, area: Rect, orientation: Orientation): PopoverSide {
  const isPastMiddle =
    orientation === 'horizontal'
      ? bounds.y + bounds.h / 2 > area.y + area.h / 2
      : bounds.x + bounds.w / 2 > area.x + area.w / 2;
  return isPastMiddle ? 'before' : 'after';
}

/** Grows or shrinks the window without moving the edge that the bar sits on. */
export function resizeFrom(
  bounds: Rect,
  size: Size,
  side: PopoverSide,
  orientation: Orientation,
): Rect {
  if (side === 'after') return { ...bounds, ...size };
  return orientation === 'horizontal'
    ? { x: bounds.x, y: bounds.y + bounds.h - size.h, ...size }
    : { x: bounds.x + bounds.w - size.w, y: bounds.y, ...size };
}
