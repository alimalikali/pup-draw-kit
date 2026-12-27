import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { _electron, test as base, expect } from '@playwright/test';
import type { Settings } from '../../src/shared/model';

export const xdotool = (...args: (string | number)[]): string =>
  execFileSync('xdotool', args.map(String), { encoding: 'utf8' });

/** The title of the window that receives the keyboard. */
export const focusedWindow = (): string => xdotool('getwindowfocus', 'getwindowname').trim();

/** Real X11 input, so clicks go wherever the window system sends them. */
export const input = {
  async key(name: string): Promise<void> {
    xdotool('key', name);
    await delay(250);
  },
  async type(text: string): Promise<void> {
    xdotool('type', text);
    await delay(250);
  },
  async click(x: number, y: number): Promise<void> {
    xdotool('mousemove', x, y);
    await delay(60);
    xdotool('click', 1);
    await delay(250);
  },
  async drag(...points: [number, number][]): Promise<void> {
    const [first, ...rest] = points;
    if (!first) return;
    xdotool('mousemove', ...first);
    await delay(60);
    xdotool('mousedown', 1);
    for (const point of rest) {
      xdotool('mousemove', ...point);
      await delay(30);
    }
    xdotool('mouseup', 1);
    await delay(250);
  },
};

export class RunningApp {
  constructor(
    readonly electron: ElectronApplication,
    readonly profile: string,
  ) {}

  async page(name: 'toolbar' | 'overlay' | 'settings'): Promise<Page> {
    const find = () => this.electron.windows().find((w) => w.url().includes(`/${name}/`));
    await expect.poll(() => find() !== undefined).toBe(true);
    const page = find();
    if (!page) throw new Error(`No ${name} window`);
    return page;
  }

  /** Bounds of a window in screen pixels. */
  async bounds(name: string) {
    return this.electron.evaluate(({ BrowserWindow }, page) => {
      const window = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes(`/${page}/`),
      );
      return window ? { ...window.getBounds(), isVisible: window.isVisible() } : null;
    }, name);
  }

  async startDrawing(): Promise<Page> {
    await input.key('ctrl+alt+a');
    const overlay = await this.page('overlay');
    await expect.poll(async () => (await this.bounds('overlay'))?.isVisible).toBe(true);
    await expect.poll(() => overlay.evaluate(() => document.hasFocus())).toBe(true);
    return overlay;
  }

  /** The middle of a part of the toolbar, in screen pixels. */
  async toolbarPoint(find: (toolbar: Page) => Locator): Promise<[number, number]> {
    const part = find(await this.page('toolbar'));
    await expect(part).toBeVisible();
    const [box, bounds] = [await part.boundingBox(), await this.bounds('toolbar')];
    if (!box || !bounds) throw new Error('The toolbar is missing');
    return [
      Math.round(bounds.x + box.x + box.width / 2),
      Math.round(bounds.y + box.y + box.height / 2),
    ];
  }

  settings(): Settings {
    return JSON.parse(readFileSync(join(this.profile, 'settings.json'), 'utf8')) as Settings;
  }

  async close(): Promise<void> {
    await this.electron.close();
  }
}

/** Counts pixels with visible ink on the overlay's canvases. */
export const inkPixels = (overlay: Page): Promise<number> =>
  overlay.evaluate(
    () =>
      new Promise<number>((resolve) => {
        requestAnimationFrame(() => {
          let count = 0;
          for (const canvas of document.querySelectorAll('canvas')) {
            const data = canvas
              .getContext('2d')
              ?.getImageData(0, 0, canvas.width, canvas.height).data;
            for (let i = 3; data && i < data.length; i += 4) if (data[i]) count++;
          }
          resolve(count);
        });
      }),
  );

/** An ordinary window that logs the clicks it receives. */
export class BystanderWindow {
  #log = '';
  readonly #process: ChildProcessWithoutNullStreams;

  constructor(geometry: string) {
    this.#process = spawn('stdbuf', ['-oL', 'xev', '-geometry', geometry, '-event', 'button']);
    this.#process.stdout.on('data', (chunk: Buffer) => {
      this.#log += chunk.toString();
    });
  }

  get clicks(): number {
    return this.#log.match(/ButtonPress event/g)?.length ?? 0;
  }

  close(): void {
    this.#process.kill();
  }
}

interface Fixtures {
  profile: string;
  networkRequests: string[];
  launch: (...args: string[]) => Promise<RunningApp>;
}

export const test = base.extend<Fixtures>({
  profile: async ({}, use) => {
    const folder = mkdtempSync(join(tmpdir(), 'pup-e2e-'));
    await use(folder);
    rmSync(folder, { recursive: true, force: true });
  },
  /** Everything the app tries to reach, seen from a proxy it is told to use. */

  networkRequests: async ({}, use) => {
    await use([]);
  },
  launch: async ({ profile, networkRequests }, use) => {
    const proxy = createServer((request, response) => {
      networkRequests.push(`${request.method} ${request.url}`);
      response.writeHead(502).end();
    });
    proxy.on('connect', (request, socket) => {
      networkRequests.push(`CONNECT ${request.url}`);
      socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const running: RunningApp[] = [];

    await use(async (...args) => {
      const isRoot = process.getuid?.() === 0;
      const electron = await _electron.launch({
        args: ['.', `--user-data-dir=${profile}`, ...(isRoot ? ['--no-sandbox'] : []), ...args],
        env: {
          ...(process.env as Record<string, string>),
          NODE_OPTIONS: '',
          XDG_SESSION_TYPE: 'x11',
          http_proxy: address,
          https_proxy: address,
          HTTP_PROXY: address,
          HTTPS_PROXY: address,
        },
      });
      const app = new RunningApp(electron, profile);
      running.push(app);
      await expect.poll(async () => (await app.bounds('toolbar'))?.isVisible).toBe(true);
      return app;
    });

    for (const app of running) await app.close().catch(() => undefined);
    proxy.close();
  },
});

export { expect };
