import { resolve } from 'node:path';
import type { BrowserWindowConstructorOptions } from 'electron';
import { app, BrowserWindow } from 'electron';
import type { PageName } from './security';
import { pageUrl } from './security';

/** Creates a hidden window with every renderer protection on, and starts loading its page. */
export function createWindow(
  page: PageName,
  options: BrowserWindowConstructorOptions,
): BrowserWindow {
  const window = new BrowserWindow({
    ...options,
    show: false,
    webPreferences: {
      preload: resolve(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
      ...options.webPreferences,
    },
  });
  window.setMenuBarVisibility(false);
  window.loadURL(pageUrl(page)).catch((error: unknown) => {
    console.error(`Could not load the ${page} window:`, error);
  });
  return window;
}

/** Keeps a window above everything, including full-screen apps where the system allows it. */
export function keepOnTop(window: BrowserWindow): void {
  window.setAlwaysOnTop(true, 'screen-saver');
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
}
