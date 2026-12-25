import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import {
  app,
  clipboard,
  ClipboardItem,
  dialog,
  globalShortcut,
  nativeTheme,
  Notification,
  screen,
  shell,
} from 'electron';
import { z } from 'zod';
import type { Rect } from '../engine';
import { CHANNELS } from '../shared/api';
import type {
  AppCommand,
  AppState,
  HotkeyAction,
  RegionResult,
  ScreenshotTarget,
  Settings,
  SettingsPatch,
  SettingsView,
} from '../shared/model';
import { captureArea, saveScreenshot } from './capture';
import { HotkeyManager } from './hotkeys';
import { IpcRouter } from './ipc';
import { OverlayManager } from './overlays';
import {
  commandSchema,
  dragPhaseSchema,
  overlayStatusSchema,
  regionSchema,
  settingsPatchSchema,
  toolbarSizeSchema,
} from './schemas';
import type { PageName } from './security';
import type { SettingsStore } from './settingsStore';
import { Toolbar } from './toolbar';
import { AppTray } from './tray';
import { createWindow } from './windows';

/** Long enough for the desktop to repaint without the toolbar before the picture is taken. */
const REPAINT_MS = 150;

const HOTKEY_COMMANDS: Readonly<Record<HotkeyAction, AppCommand>> = {
  toggleDraw: { type: 'toggle-draw' },
  clear: { type: 'clear' },
  screenshot: { type: 'screenshot', target: 'region' },
  screenshotFull: { type: 'screenshot', target: 'full' },
};

type EditableState = Pick<AppState, 'mode' | 'tool' | 'style' | 'board'>;

/** Owns the app's state and carries out every command, wherever it came from. */
export class AppController {
  #state: EditableState = {
    mode: 'click-through',
    tool: 'pen',
    style: { color: '#ff3b30', width: 4, opacity: 1 },
    board: 'none',
  };
  #isTakingScreenshot = false;
  #resolveRegion: ((result: RegionResult) => void) | null = null;
  #settingsWindow: BrowserWindow | null = null;
  readonly #overlays: OverlayManager;
  readonly #toolbar: Toolbar;
  readonly #tray: AppTray;
  readonly #hotkeys: HotkeyManager;

  constructor(private readonly store: SettingsStore) {
    const { theme, toolbar, hotkeys } = store.current;
    nativeTheme.themeSource = theme;
    this.#overlays = new OverlayManager(() => {
      this.#broadcast();
    });
    this.#toolbar = new Toolbar(toolbar.position, toolbar.orientation, {
      onMoved: (position) => {
        this.#saveToolbar({ position });
      },
      onSide: () => {
        this.#broadcast();
      },
    });
    this.#tray = new AppTray((command) => {
      this.dispatch(command);
    });
    this.#hotkeys = new HotkeyManager(globalShortcut, (action) => {
      this.dispatch(HOTKEY_COMMANDS[action]);
    });
    this.#hotkeys.apply(hotkeys);
    screen.on('display-removed', () => {
      this.#toolbar.ensureVisible();
    });
    this.#registerIpc();
    this.#broadcast();
  }

  dispatch(command: AppCommand): void {
    switch (command.type) {
      case 'toggle-draw':
        this.#setMode(this.#state.mode === 'draw' ? 'click-through' : 'draw');
        break;
      case 'set-mode':
        this.#setMode(command.mode);
        break;
      case 'set-tool':
        this.#update({ tool: command.tool });
        this.#setMode('draw');
        break;
      case 'set-style':
        this.#update({ style: { ...this.#state.style, ...command.style } });
        break;
      case 'set-board':
        this.#update({ board: command.board });
        if (command.board !== 'none') this.#setMode('draw');
        break;
      case 'undo':
      case 'redo':
        this.#overlays.send(command.type);
        break;
      case 'clear':
        this.#overlays.sendToAll('clear');
        break;
      case 'screenshot':
        void this.#takeScreenshot(command.target);
        break;
      case 'set-collapsed':
        this.#saveToolbar({ collapsed: command.collapsed });
        break;
      case 'set-orientation':
        this.#toolbar.setOrientation(command.orientation);
        this.#saveToolbar({ orientation: command.orientation });
        break;
      case 'pause-hotkeys':
        if (command.paused) this.#hotkeys.release();
        else this.#hotkeys.apply(this.store.current.hotkeys);
        break;
      case 'open-settings':
        this.#openSettings();
        break;
      case 'quit':
        app.quit();
        break;
    }
  }

  dispose(): void {
    this.#hotkeys.release();
    this.#tray.destroy();
  }

  #registerIpc(): void {
    const router = new IpcRouter((id) => this.#roleOf(id));
    const nothing = z.undefined();
    router.on(CHANNELS.command, ['overlay', 'toolbar', 'settings'], commandSchema, (command) => {
      this.dispatch(command);
    });
    router.handle(CHANNELS.getState, ['overlay', 'toolbar'], nothing, () => this.#snapshot());
    router.on(CHANNELS.overlayReady, ['overlay'], nothing, (_payload, sender) => {
      this.#overlays.markReady(sender);
    });
    router.on(CHANNELS.overlayStatus, ['overlay'], overlayStatusSchema, (status, sender) => {
      this.#overlays.setStatus(sender, status);
    });
    router.on(CHANNELS.overlayRegion, ['overlay'], regionSchema, (result) => {
      this.#resolveRegion?.(result);
    });
    router.on(CHANNELS.toolbarSize, ['toolbar'], toolbarSizeSchema, (size) => {
      this.#toolbar.resize(size);
      if (!this.#isTakingScreenshot) this.#toolbar.show();
    });
    router.on(CHANNELS.toolbarDrag, ['toolbar'], dragPhaseSchema, (phase) => {
      this.#toolbar.drag(phase);
    });
    router.handle(CHANNELS.getSettings, ['settings'], nothing, () => this.#settingsView());
    router.handle(CHANNELS.updateSettings, ['settings'], settingsPatchSchema, (patch) =>
      this.#updateSettings(patch),
    );
    router.handle(CHANNELS.chooseFolder, ['settings'], nothing, () => this.#chooseFolder());
  }

  #roleOf(webContentsId: number): PageName | null {
    if (this.#toolbar.window.webContents.id === webContentsId) return 'toolbar';
    if (this.#settingsWindow?.webContents.id === webContentsId) return 'settings';
    return this.#overlays.owns(webContentsId) ? 'overlay' : null;
  }

  #setMode(mode: AppState['mode']): void {
    if (this.#isTakingScreenshot || mode === this.#state.mode) return;
    if (mode === 'draw') {
      this.#update({ mode });
      void this.#overlays.capture().then(() => {
        this.#toolbar.show();
      });
    } else {
      this.#overlays.sendToAll('cancel');
      // The board covers the screen, so it would hide the apps that clicks go through to.
      this.#update({ mode, board: 'none' });
      this.#overlays.release();
    }
  }

  #update(patch: Partial<EditableState>): void {
    this.#state = { ...this.#state, ...patch };
    this.#broadcast();
  }

  #snapshot(): AppState {
    const { toolbar, hotkeys, fadeSeconds } = this.store.current;
    const { canUndo, canRedo } = this.#overlays.status;
    return {
      ...this.#state,
      canUndo,
      canRedo,
      fadeSeconds,
      hotkeys,
      orientation: toolbar.orientation,
      collapsed: toolbar.collapsed,
      popoverSide: this.#toolbar.side,
      hasHotkeyProblem: Object.keys(this.#hotkeys.problems).length > 0,
    };
  }

  #broadcast(): void {
    const state = this.#snapshot();
    this.#toolbar.broadcast(state);
    this.#overlays.broadcast(state);
    this.#tray.update(state.mode, state.hotkeys);
  }

  async #takeScreenshot(target: ScreenshotTarget): Promise<void> {
    if (this.#isTakingScreenshot) return;
    this.#isTakingScreenshot = true;
    try {
      const area = await this.#chooseArea(target);
      if (!area) return;
      this.#toolbar.hide();
      await delay(REPAINT_MS);
      const image = await captureArea(area.display, area.rect);
      const png = new Uint8Array(image.toPNG());
      await clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) }),
      ]);
      const file = await saveScreenshot(png, this.#screenshotFolder());
      this.#notify('Screenshot copied and saved', file, () => {
        shell.showItemInFolder(file);
      });
    } catch (error) {
      console.error('Screenshot failed:', error);
      const reason = error instanceof Error ? error.message : 'Unknown error';
      this.#notify('Screenshot failed', reason);
    } finally {
      this.#isTakingScreenshot = false;
      this.#toolbar.show();
      if (this.#state.mode === 'click-through') this.#overlays.release();
    }
  }

  async #chooseArea(
    target: ScreenshotTarget,
  ): Promise<{ display: Electron.Display; rect: Rect } | null> {
    const wholeDisplay = (display: Electron.Display) => ({
      display,
      rect: { x: 0, y: 0, w: display.bounds.width, h: display.bounds.height },
    });
    if (target === 'full') {
      return wholeDisplay(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()));
    }
    await this.#overlays.capture();
    this.#overlays.pin();
    const display = this.#overlays.activeDisplay;
    if (!display) return null;
    const result = await new Promise<RegionResult>((resolve) => {
      this.#resolveRegion = resolve;
      this.#overlays.send('select-region');
    });
    this.#resolveRegion = null;
    if (result.type === 'cancelled') return null;
    return result.type === 'full' ? wholeDisplay(display) : { display, rect: result.rect };
  }

  #notify(title: string, body: string, onClick?: () => void): void {
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title, body, silent: true });
    if (onClick) notification.on('click', onClick);
    notification.show();
  }

  #screenshotFolder(): string {
    return this.store.current.screenshotFolder ?? app.getPath('pictures');
  }

  #saveToolbar(patch: Partial<Settings['toolbar']>): void {
    this.store.update({ toolbar: { ...this.store.current.toolbar, ...patch } });
    this.#broadcast();
  }

  #settingsView(): SettingsView {
    return {
      settings: this.store.current,
      problems: this.#hotkeys.problems,
      screenshotFolder: this.#screenshotFolder(),
      platform: process.platform,
    };
  }

  #updateSettings({ hotkeys, ...rest }: SettingsPatch): SettingsView {
    const current = this.store.current;
    this.store.update({ ...rest, hotkeys: { ...current.hotkeys, ...hotkeys } });
    if (hotkeys) this.#hotkeys.apply(this.store.current.hotkeys);
    if (rest.theme) nativeTheme.themeSource = rest.theme;
    this.#broadcast();
    return this.#settingsView();
  }

  async #chooseFolder(): Promise<SettingsView> {
    const options: Electron.OpenDialogOptions = {
      title: 'Save screenshots in',
      defaultPath: this.#screenshotFolder(),
      properties: ['openDirectory', 'createDirectory'],
    };
    const { filePaths } = this.#settingsWindow
      ? await dialog.showOpenDialog(this.#settingsWindow, options)
      : await dialog.showOpenDialog(options);
    const [folder] = filePaths;
    if (folder) this.store.update({ screenshotFolder: folder });
    return this.#settingsView();
  }

  #openSettings(): void {
    this.#setMode('click-through');
    if (this.#settingsWindow) {
      this.#settingsWindow.show();
      this.#settingsWindow.focus();
      return;
    }
    const window = createWindow('settings', {
      width: 560,
      height: 640,
      title: 'Pup Draw Kit settings',
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f1d1b' : '#faf8f5',
    });
    this.#settingsWindow = window;
    window.once('ready-to-show', () => {
      window.show();
    });
    window.on('closed', () => {
      this.#settingsWindow = null;
      // The window can close while it is recording a hotkey.
      this.#hotkeys.apply(this.store.current.hotkeys);
    });
  }
}
