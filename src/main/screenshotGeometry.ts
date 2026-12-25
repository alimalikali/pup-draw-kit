import type { Rect, Size } from '../engine';

export interface ImageRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The pixels to keep from a capture. `captured` is the area the image shows and `wanted` the
 * area to keep, both in the same screen coordinates.
 */
export function cropFor(image: Size, captured: Rect, wanted: Rect): ImageRect {
  const scaleX = image.w / captured.w;
  const scaleY = image.h / captured.h;
  const clamp = (value: number, max: number): number => Math.max(0, Math.min(max, value));
  const left = clamp(Math.round((wanted.x - captured.x) * scaleX), image.w - 1);
  const top = clamp(Math.round((wanted.y - captured.y) * scaleY), image.h - 1);
  const right = clamp(Math.round((wanted.x + wanted.w - captured.x) * scaleX), image.w);
  const bottom = clamp(Math.round((wanted.y + wanted.h - captured.y) * scaleY), image.h);
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

const pad = (value: number): string => String(value).padStart(2, '0');

export function screenshotName(date: Date, attempt = 0): string {
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('.');
  return `Pup Draw Kit ${day} at ${time}${attempt > 0 ? ` (${attempt})` : ''}.png`;
}
