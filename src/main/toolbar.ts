import type { BrowserWindow, Display, Rectangle } from 'electron';
import { screen } from 'electron';
import type { Point, Rect, Size } from '../engine';
import { CHANNELS } from '../shared/api';
import type { AppState, DragPhase, Orientation, PopoverSide } from '../shared/model';
import {
  defaultPosition,
  edgePosition,
  keepInside,
  popoverSide,
  resizeFrom,
} from './toolbarPlacement';
import { createWindow, keepOnTop } from './windows';

const INITIAL_SIZE: Size = { w: 640, h: 60 };

type Placement = 'default' | 'saved' | 'edge';

const toRect = ({ x, y, width, height }: Rectangle): Rect => ({ x, y, w: width, h: height });

/**
 * The floating toolbar. It never takes focus, so clicking it doesn't interrupt the app
 * underneath or the overlay. It is moved here rather than by the window manager because
 * window managers ignore windows that can't be focused.
 */
export class Toolbar {
  readonly window: BrowserWindow;
  #bounds: Rect;
  #side: PopoverSide;
  /** Where the bar goes once its page has reported a size that fits the placement. */
  #placement: Placement | null;
  #grab: Point | null = null;

  constructor(
    position: Point | null,
    private orientation: Orientation,
    private readonly events: { onMoved: (position: Point) => void; onSide: () => void },
  ) {
    this.#placement = position ? 'saved' : 'default';
    const area = toRect(screen.getPrimaryDisplay().workArea);
    this.#bounds = { ...(position ?? defaultPosition(area, INITIAL_SIZE)), ...INITIAL_SIZE };
    this.#side = popoverSide(this.#bounds, this.#area(), orientation);
    this.window = createWindow('toolbar', {
      x: this.#bounds.x,
      y: this.#bounds.y,
      width: this.#bounds.w,
      height: this.#bounds.h,
      title: 'Pup Draw Kit toolbar',
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      focusable: false,
      skipTaskbar: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
    });
    keepOnTop(this.window);
  }

  get side(): PopoverSide {
    return this.#side;
  }

  show(): void {
    this.window.showInactive();
    this.window.moveTop();
  }

  hide(): void {
    this.window.hide();
  }

  broadcast(state: AppState): void {
    if (!this.window.isDestroyed()) this.window.webContents.send(CHANNELS.state, state);
  }

  setOrientation(orientation: Orientation): void {
    if (orientation === this.orientation) return;
    this.orientation = orientation;
    // Turning in place would drop the bar onto the middle of the screen.
    this.#placement = 'edge';
  }

  resize(size: Size): void {
    const isTurned = this.orientation === 'vertical' ? size.h > size.w : size.w > size.h;
    // The page reports once more in the old direction before it turns.
    if (this.#placement === 'edge' && !isTurned) return;
    const placement = this.#placement;
    this.#placement = null;
    const area = this.#area();
    const next = keepInside(this.#place(placement, size, area), area);
    if (this.#grab) {
      // Keep the paw under the cursor when a popover closes at the start of a drag.
      this.#grab = {
        x: this.#grab.x - (next.x - this.#bounds.x),
        y: this.#grab.y - (next.y - this.#bounds.y),
      };
    }
    this.#setBounds(next);
    if (placement) this.#updateSide();
    if (placement === 'edge') this.events.onMoved({ x: next.x, y: next.y });
  }

  #place(placement: Placement | null, size: Size, area: Rect): Rect {
    switch (placement) {
      case 'default':
        return { ...defaultPosition(area, size), ...size };
      case 'saved':
        return { ...this.#bounds, ...size };
      case 'edge':
        return { ...edgePosition(this.#bounds, area, size, this.orientation), ...size };
      case null:
        return resizeFrom(this.#bounds, size, this.#side, this.orientation);
    }
  }

  drag(phase: DragPhase): void {
    const cursor = screen.getCursorScreenPoint();
    if (phase === 'start') {
      this.#grab = { x: cursor.x - this.#bounds.x, y: cursor.y - this.#bounds.y };
      return;
    }
    if (!this.#grab) return;
    const moved = { ...this.#bounds, x: cursor.x - this.#grab.x, y: cursor.y - this.#grab.y };
    this.#setBounds(keepInside(moved, toRect(screen.getDisplayNearestPoint(cursor).workArea)));
    if (phase === 'end') {
      this.#grab = null;
      this.#updateSide();
      this.events.onMoved({ x: this.#bounds.x, y: this.#bounds.y });
    }
  }

  /** Brings the toolbar back when the display it was on changes or goes away. */
  ensureVisible(): void {
    this.#setBounds(keepInside(this.#bounds, this.#area()));
    this.#updateSide();
  }

  #area(): Rect {
    const { x, y, w, h } = this.#bounds;
    const display: Display = screen.getDisplayMatching({ x, y, width: w, height: h });
    return toRect(display.workArea);
  }

  #updateSide(): void {
    const side = popoverSide(this.#bounds, this.#area(), this.orientation);
    if (side === this.#side) return;
    this.#side = side;
    this.events.onSide();
  }

  #setBounds(bounds: Rect): void {
    this.#bounds = bounds;
    if (this.window.isDestroyed()) return;
    this.window.setBounds({ x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h });
  }
}
