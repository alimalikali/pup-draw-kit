import type { Point, Rect } from '../../engine';
import { rectFromPoints } from '../../engine';
import type { RegionResult } from '../../shared/model';

const MIN_REGION = 5;

const element = (className: string, parent: HTMLElement): HTMLElement => {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
};

const nextFrame = (): Promise<unknown> => new Promise(requestAnimationFrame);

/** Asks for a rectangle. Resolves once the picker is gone from the screen. */
export async function pickRegion(signal: AbortSignal): Promise<RegionResult> {
  const layer = element('region', document.body);
  const hint = element('region__hint', layer);
  hint.textContent = 'Drag to capture a region. Enter for the full screen, Esc to cancel.';
  const done = new AbortController();
  const options = { signal: done.signal };

  const result = await new Promise<RegionResult>((resolve) => {
    let origin: Point | null = null;
    let frame: HTMLElement | null = null;
    const rectTo = (event: PointerEvent, from: Point): Rect =>
      rectFromPoints(from, { x: event.clientX, y: event.clientY });

    layer.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0 || origin) return;
        layer.setPointerCapture(event.pointerId);
        origin = { x: event.clientX, y: event.clientY };
        frame = element('region__frame', layer);
        layer.dataset['dragging'] = '';
      },
      options,
    );
    layer.addEventListener(
      'pointermove',
      (event) => {
        if (!origin || !frame) return;
        const { x, y, w, h } = rectTo(event, origin);
        Object.assign(frame.style, {
          left: `${x}px`,
          top: `${y}px`,
          width: `${w}px`,
          height: `${h}px`,
        });
      },
      options,
    );
    layer.addEventListener(
      'pointerup',
      (event) => {
        if (!origin) return;
        const rect = rectTo(event, origin);
        if (rect.w >= MIN_REGION && rect.h >= MIN_REGION) {
          resolve({ type: 'region', rect });
          return;
        }
        origin = null;
        frame?.remove();
        delete layer.dataset['dragging'];
      },
      options,
    );
    window.addEventListener(
      'keydown',
      (event) => {
        event.stopImmediatePropagation();
        if (event.key === 'Escape') resolve({ type: 'cancelled' });
        if (event.key === 'Enter') resolve({ type: 'full' });
      },
      { ...options, capture: true },
    );
    signal.addEventListener('abort', () => {
      resolve({ type: 'cancelled' });
    });
  });

  done.abort();
  layer.remove();
  // Two frames: one to draw without the picker and one to know that it was shown.
  await nextFrame();
  await nextFrame();
  return result;
}
