import type { BrowserWindow, Display, Rectangle } from 'electron';
import { screen } from 'electron';
import type { Point, Rect, Size } from '../engine';
import { CHANNELS } from '../shared/api';
import type { AppState, DragPhase, Orientation, PopoverSide } from '../shared/model';
import { defaultPosition, keepInside, popoverSide, resizeFrom } from './toolbarPlacement';
import { createWindow, keepOnTop } from './windows';

const INITIAL_SIZE: Size = { w: 640, h: 60 };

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
  #isPlaced: boolean;
  #grab: Point | null = null;

  constructor(
    position: Point | null,
    private orientation: Orientation,
    private readonly events: { onMoved: (position: Point) => void; onSide: () => void },
  ) {
    this.#isPlaced = position !== null;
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
    this.orientation = orientation;
    this.#updateSide();
  }

  resize(size: Size): void {
    const next = this.#isPlaced
      ? resizeFrom(this.#bounds, size, this.#side, this.orientation)
      : { ...defaultPosition(this.#area(), size), ...size };
    this.#isPlaced = true;
    this.#setBounds(keepInside(next, this.#area()));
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

  /** Brings the toolbar back when the display it was on goes away. */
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
