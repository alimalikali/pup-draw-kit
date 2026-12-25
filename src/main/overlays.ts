import type { BrowserWindow, Display } from 'electron';
import { screen } from 'electron';
import { CHANNELS } from '../shared/api';
import type { AppState, OverlayAction, OverlayStatus } from '../shared/model';
import { createWindow, keepOnTop } from './windows';

const FOLLOW_CURSOR_MS = 150;
const IDLE_STATUS: OverlayStatus = {
  canUndo: false,
  canRedo: false,
  isEmpty: true,
  isBusy: false,
};

class Overlay {
  readonly window: BrowserWindow;
  readonly whenReady: Promise<void>;
  status = IDLE_STATUS;
  markReady: () => void = () => undefined;

  constructor(readonly display: Display) {
    this.whenReady = new Promise((resolve) => {
      this.markReady = resolve;
    });
    this.window = createWindow('overlay', {
      ...display.bounds,
      title: 'Pup Draw Kit overlay',
      // A panel can take the keyboard without making macOS switch apps.
      ...(process.platform === 'darwin' && { type: 'panel' }),
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      enableLargerThanScreen: true,
      webPreferences: { backgroundThrottling: false },
    });
    keepOnTop(this.window);
  }

  send(action: OverlayAction): void {
    void this.whenReady.then(() => {
      if (!this.window.isDestroyed()) {
        this.window.webContents.send(CHANNELS.overlayAction, action);
      }
    });
  }

  /** Takes the pointer and keyboard. */
  async capture(): Promise<void> {
    await this.whenReady;
    if (this.window.isDestroyed()) return;
    this.window.setIgnoreMouseEvents(false);
    this.window.show();
    this.window.focus();
  }

  /** Lets clicks through. An overlay without ink is hidden, so it costs nothing. */
  release(): void {
    if (this.window.isDestroyed()) return;
    this.window.setIgnoreMouseEvents(true);
    const hadFocus = this.window.isFocused();
    if (this.status.isEmpty) {
      this.window.hide();
    } else if (hadFocus && process.platform === 'linux') {
      // X11 leaves the keyboard with a blurred window. Unmapping it hands focus back to the
      // window that had it before.
      this.window.hide();
      this.#showClickThrough();
    } else if (hadFocus) {
      this.window.blur();
    } else if (!this.window.isVisible()) {
      this.#showClickThrough();
    }
  }

  /** Showing a window resets its input region on X11, and setting the same value is ignored. */
  #showClickThrough(): void {
    this.window.showInactive();
    this.window.setIgnoreMouseEvents(false);
    this.window.setIgnoreMouseEvents(true);
  }
}

/** One overlay per display, created the first time that display is drawn on. */
export class OverlayManager {
  readonly #overlays = new Map<number, Overlay>();
  #active: Overlay | null = null;
  #isCapturing = false;
  #followTimer: NodeJS.Timeout | null = null;

  constructor(private readonly onStatus: () => void) {
    screen.on('display-removed', (_event, display) => {
      this.#remove(display.id);
    });
    screen.on('display-metrics-changed', (_event, display) => {
      const window = this.#overlays.get(display.id)?.window;
      if (window && !window.isDestroyed()) window.setBounds(display.bounds);
    });
  }

  get status(): OverlayStatus {
    return this.#active?.status ?? IDLE_STATUS;
  }

  get activeDisplay(): Display | null {
    return this.#active?.display ?? null;
  }

  owns(webContentsId: number): boolean {
    return this.#find(webContentsId) !== undefined;
  }

  markReady(webContentsId: number): void {
    this.#find(webContentsId)?.markReady();
  }

  setStatus(webContentsId: number, status: OverlayStatus): void {
    const overlay = this.#find(webContentsId);
    if (!overlay) return;
    overlay.status = status;
    if (!this.#isCapturing) overlay.release();
    if (overlay === this.#active) this.onStatus();
  }

  broadcast(state: AppState): void {
    for (const { window } of this.#overlays.values()) {
      if (!window.isDestroyed()) window.webContents.send(CHANNELS.state, state);
    }
  }

  /** Starts drawing on the display under the cursor, and follows it to other displays. */
  async capture(): Promise<void> {
    this.#isCapturing = true;
    this.#followTimer ??= setInterval(() => {
      if (screen.getAllDisplays().length > 1 && !this.status.isBusy) void this.#captureCurrent();
    }, FOLLOW_CURSOR_MS);
    await this.#captureCurrent();
  }

  release(): void {
    this.#isCapturing = false;
    if (this.#followTimer) clearInterval(this.#followTimer);
    this.#followTimer = null;
    this.#active?.release();
  }

  /** Stops following the cursor, so that the display being captured can't change. */
  pin(): void {
    if (this.#followTimer) clearInterval(this.#followTimer);
    this.#followTimer = null;
  }

  send(action: OverlayAction): void {
    this.#active?.send(action);
  }

  sendToAll(action: OverlayAction): void {
    for (const overlay of this.#overlays.values()) overlay.send(action);
  }

  async #captureCurrent(): Promise<void> {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    if (this.#active?.display.id === display.id && this.#active.window.isVisible()) return;
    const previous = this.#active;
    const next = this.#overlays.get(display.id) ?? this.#create(display);
    this.#active = next;
    if (previous && previous !== next) previous.release();
    await next.whenReady;
    // The mode or the display may have changed while the page was loading.
    if (this.#isCapturing && this.#active === next) {
      await next.capture();
      this.onStatus();
    }
  }

  #create(display: Display): Overlay {
    const overlay = new Overlay(display);
    this.#overlays.set(display.id, overlay);
    overlay.window.on('closed', () => {
      this.#remove(display.id);
    });
    return overlay;
  }

  #remove(displayId: number): void {
    const overlay = this.#overlays.get(displayId);
    if (!overlay) return;
    this.#overlays.delete(displayId);
    if (this.#active === overlay) this.#active = null;
    if (!overlay.window.isDestroyed()) overlay.window.destroy();
    this.onStatus();
  }

  #find(webContentsId: number): Overlay | undefined {
    return [...this.#overlays.values()].find(
      ({ window }) => !window.isDestroyed() && window.webContents.id === webContentsId,
    );
  }
}
