import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Display, NativeImage } from 'electron';
import { desktopCapturer, screen } from 'electron';
import type { Rect } from '../engine';
import { cropFor, screenshotName } from './screenshotGeometry';

const union = (displays: readonly Display[]): Rect => {
  const x = Math.min(...displays.map(({ bounds }) => bounds.x));
  const y = Math.min(...displays.map(({ bounds }) => bounds.y));
  return {
    x,
    y,
    w: Math.max(...displays.map(({ bounds }) => bounds.x + bounds.width)) - x,
    h: Math.max(...displays.map(({ bounds }) => bounds.y + bounds.height)) - y,
  };
};

const aspect = (w: number, h: number): number => w / h;

/** Captures `area` of a display at full resolution. `area` is relative to the display. */
export async function captureArea(display: Display, area: Rect): Promise<NativeImage> {
  const displays = screen.getAllDisplays();
  const { bounds, scaleFactor } = display;
  const everything = union(displays);
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.round(bounds.width * scaleFactor),
      height: Math.round(bounds.height * scaleFactor),
    },
  });
  const index = displays.findIndex(({ id }) => id === display.id);
  const source =
    sources.find(({ display_id }) => display_id === String(display.id)) ??
    (sources.length === displays.length ? sources[index] : sources[0]);
  if (!source || source.thumbnail.isEmpty()) {
    throw new Error('The system did not provide a picture of the screen.');
  }
  const { width, height } = source.thumbnail.getSize();
  // Some Linux setups offer one picture of all displays together.
  const isWholeDesktop =
    displays.length > 1 &&
    sources.length === 1 &&
    Math.abs(aspect(width, height) - aspect(everything.w, everything.h)) <
      Math.abs(aspect(width, height) - aspect(bounds.width, bounds.height));
  const captured = isWholeDesktop
    ? everything
    : { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height };
  const wanted = { ...area, x: area.x + bounds.x, y: area.y + bounds.y };
  return source.thumbnail.crop(cropFor({ w: width, h: height }, captured, wanted));
}

const MAX_ATTEMPTS = 100;

/** Saves a PNG under a new name. Existing files are never overwritten. */
export async function saveScreenshot(png: Uint8Array, folder: string): Promise<string> {
  await mkdir(folder, { recursive: true });
  const now = new Date();
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const file = join(folder, screenshotName(now, attempt));
    try {
      await writeFile(file, png, { flag: 'wx' });
      return file;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
    }
  }
  throw new Error('Could not find a free file name.');
}
