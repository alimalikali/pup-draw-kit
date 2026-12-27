import type { BrowserWindow, Display } from 'electron';
import { app, screen } from 'electron';
import { CHANNELS } from '../shared/api';
import type { AppState, OverlayAction, OverlayStatus } from '../shared/model';
import { createWindow, keepOnTop } from './windows';

const FOLLOW_CURSOR_MS = 150;
/** How long a page may be frozen before it is given up. */
const UNRESPONSIVE_MS = 4000;
const IDLE_STATUS: OverlayStatus = {
  canUndo: false,
  canRedo: false,
  isEmpty: true,
  isBusy: false,
  hasDiagram: false,
};

class Overlay {
  readonly window: BrowserWindow;
  readonly whenReady: Promise<void>;
  status = IDLE_STATUS;
  /** Whether this overlay has the pointer and keyboard. A visible overlay may not. */
  isCapturing = false;
  /** False while the display is unplugged or asleep. The drawings wait for it to come back. */
  isConnected = true;
  markReady: () => void = () => undefined;

  constructor(public display: Display) {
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
    this.isCapturing = true;
    this.window.setIgnoreMouseEvents(false);
    this.window.show();
    // Chromium creates a window that would fill the display one pixel smaller on Linux.
    this.window.setBounds(this.display.bounds);
    this.window.focus();
  }

  moveTo(display: Display): void {
    this.display = display;
    if (!this.window.isDestroyed()) this.window.setBounds(display.bounds);
  }

  /** Lets clicks through. An overlay without ink is hidden, so it costs nothing. */
  release(): void {
    if (this.window.isDestroyed()) return;
    this.isCapturing = false;
    this.window.setIgnoreMouseEvents(true);
    const hadFocus = this.window.isFocused();
    if (this.status.isEmpty || !this.isConnected) {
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

interface OverlayEvents {
  onStatus(): void;
  /** The overlay in use went away. `canContinue` is false when drawing should stop. */
  onLost(canContinue: boolean): void;
  /** The window manager was asked to close the overlay, for example with Alt+F4. */
  onCloseRequest(): void;
}

/** One overlay per display, created the first time that display is drawn on. */
export class OverlayManager {
  readonly #overlays = new Map<number, Overlay>();
  #active: Overlay | null = null;
  #isCapturing = false;
  #isQuitting = false;
  #followTimer: NodeJS.Timeout | null = null;

  constructor(private readonly events: OverlayEvents) {
    app.once('before-quit', () => {
      this.#isQuitting = true;
    });
    screen.on('display-removed', (_event, display) => {
      this.#disconnect(display.id);
    });
    screen.on('display-added', (_event, display) => {
      const overlay = this.#overlays.get(display.id);
      if (!overlay) return;
      overlay.isConnected = true;
      overlay.moveTo(display);
      if (!overlay.isCapturing) overlay.release();
    });
    screen.on('display-metrics-changed', (_event, display) => {
      this.#overlays.get(display.id)?.moveTo(display);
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
    if (!overlay.isCapturing) overlay.release();
    if (overlay === this.#active) this.events.onStatus();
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

  /** Lets the pointer reach whatever the system shows underneath, such as its screen picker. */
  setPassThrough(isPassThrough: boolean): void {
    const overlay = this.#active;
    if (overlay?.isCapturing && !overlay.window.isDestroyed()) {
      overlay.window.setIgnoreMouseEvents(isPassThrough);
    }
  }

  send(action: OverlayAction): void {
    this.#active?.send(action);
  }

  sendToAll(action: OverlayAction): void {
    for (const overlay of this.#overlays.values()) overlay.send(action);
  }

  async #captureCurrent(): Promise<void> {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    if (this.#active?.display.id === display.id && this.#active.isCapturing) return;
    const previous = this.#active;
    const next = this.#overlays.get(display.id) ?? this.#create(display);
    this.#active = next;
    if (previous && previous !== next) previous.release();
    await next.whenReady;
    // The mode or the display may have changed while the page was loading.
    if (this.#isCapturing && this.#active === next) {
      await next.capture();
      this.events.onStatus();
    }
  }

  #create(display: Display): Overlay {
    const overlay = new Overlay(display);
    this.#overlays.set(display.id, overlay);
    const { window } = overlay;
    window.on('close', (event) => {
      if (this.#isQuitting) return;
      event.preventDefault();
      this.events.onCloseRequest();
    });
    window.on('closed', () => {
      this.#remove(overlay);
    });
    // A dead or frozen page would keep blocking every click on the desktop.
    window.webContents.on('render-process-gone', (_event, { reason }) => {
      console.error(`An overlay stopped working: ${reason}`);
      this.#remove(overlay);
    });
    let frozen: NodeJS.Timeout | undefined;
    window.on('unresponsive', () => {
      frozen = setTimeout(() => {
        this.#remove(overlay);
      }, UNRESPONSIVE_MS);
    });
    window.on('responsive', () => {
      clearTimeout(frozen);
    });
    return overlay;
  }

  /** Keeps the drawings, because a monitor that goes to sleep also counts as removed. */
  #disconnect(displayId: number): void {
    const overlay = this.#overlays.get(displayId);
    if (!overlay) return;
    overlay.isConnected = false;
    overlay.release();
    if (this.#active !== overlay) return;
    this.#active = null;
    this.events.onLost(true);
  }

  #remove(overlay: Overlay): void {
    if (this.#overlays.get(overlay.display.id) !== overlay) return;
    this.#overlays.delete(overlay.display.id);
    // Anything waiting for the page has to go on without it.
    overlay.markReady();
    if (!overlay.window.isDestroyed()) overlay.window.destroy();
    if (this.#active !== overlay || this.#isQuitting) return;
    this.#active = null;
    this.events.onLost(false);
  }

  #find(webContentsId: number): Overlay | undefined {
    return [...this.#overlays.values()].find(
      ({ window }) => !window.isDestroyed() && window.webContents.id === webContentsId,
    );
  }
}
