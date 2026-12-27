import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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
  void loadPage(window, page);
  return window;
}

const LOAD_ATTEMPTS = 3;

/** Retries, because a page that fails to load once would leave its window hidden for good. */
async function loadPage(window: BrowserWindow, page: PageName): Promise<void> {
  for (let attempt = 1; attempt <= LOAD_ATTEMPTS && !window.isDestroyed(); attempt++) {
    try {
      await window.loadURL(pageUrl(page));
      return;
    } catch (error) {
      console.error(`Could not load the ${page} window (attempt ${attempt}):`, error);
      await delay(100 * attempt);
    }
  }
}

/** Keeps a window above everything, including full-screen apps where the system allows it. */
export function keepOnTop(window: BrowserWindow): void {
  window.setAlwaysOnTop(true, 'screen-saver');
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
}
