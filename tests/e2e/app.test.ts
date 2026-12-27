import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import electronPath from 'electron';
import type { AppCommand } from '../../src/shared/model';
import { DEFAULT_SETTINGS, PALETTE } from '../../src/shared/model';
import type { RunningApp } from './desktop';
import { BystanderWindow, expect, focusedWindow, inkPixels, input, test, xdotool } from './desktop';

test('starts with a toolbar and locked-down windows', async ({ launch }) => {
  const app = await launch();
  const toolbar = await app.page('toolbar');
  await expect(toolbar.getByRole('button', { name: 'Start drawing' })).toBeVisible();
  await expect(toolbar.getByRole('note')).toContainText('Ctrl + Alt + A to draw');
  await input.key('ctrl+alt+a');
  await expect(toolbar.getByRole('button', { name: 'Stop drawing' })).toBeVisible();
  await input.key('Escape');
  await expect(toolbar.getByRole('note')).toHaveCount(0);
  const exposed = await toolbar.evaluate(() => ({
    node: 'process' in window || 'require' in window,
    api: Object.keys(window.pup).sort(),
  }));
  expect(exposed).toEqual({
    node: false,
    api: ['getState', 'onState', 'overlay', 'send', 'settings', 'toolbar'],
  });
});

test('draws, erases, undoes and clears with real input', async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  await input.drag([200, 200], [300, 260], [400, 200]);
  const one = await inkPixels(overlay);
  expect(one).toBeGreaterThan(500);
  await input.key('r');
  await input.drag([600, 200], [700, 300], [800, 400]);
  const two = await inkPixels(overlay);
  expect(two).toBeGreaterThan(one);
  await input.key('e');
  await input.drag([590, 300], [610, 300]);
  expect(await inkPixels(overlay)).toBe(one);
  await input.key('ctrl+z');
  expect(await inkPixels(overlay)).toBe(two);
  await input.key('ctrl+alt+x');
  expect(await inkPixels(overlay)).toBe(0);
});

test('types text on the screen', async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  await input.key('t');
  await input.click(300, 300);
  await input.type('hello vet');
  await input.key('Escape');
  expect(await inkPixels(overlay)).toBeGreaterThan(200);
  expect(await overlay.locator('textarea').count()).toBe(0);
});

test('lets clicks through while ink stays visible, and keeps the toolbar usable', async ({
  launch,
}) => {
  const bystander = new BystanderWindow('400x300+100+100');
  try {
    const app = await launch();
    await input.click(300, 250);
    expect(bystander.clicks).toBe(1);
    expect(focusedWindow()).toBe('Event Tester');

    const overlay = await app.startDrawing();
    await input.drag([200, 200], [300, 260], [400, 200]);
    expect(bystander.clicks).toBe(1);

    await input.key('Escape');
    expect((await app.bounds('overlay'))?.isVisible).toBe(true);
    expect(focusedWindow()).toBe('Event Tester');
    await input.click(300, 250);
    expect(bystander.clicks).toBe(2);
    expect(await inkPixels(overlay)).toBeGreaterThan(500);

    const toolbar = await app.page('toolbar');
    await input.click(
      ...(await app.toolbarPoint((page) => page.getByRole('button', { name: 'Clear all' }))),
    );
    expect(await inkPixels(overlay)).toBe(0);
    expect((await app.bounds('overlay'))?.isVisible).toBe(false);

    await toolbar.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(async () => (await app.bounds('overlay'))?.isVisible).toBe(true);
    await input.click(300, 250);
    expect(bystander.clicks).toBe(3);
  } finally {
    bystander.close();
  }
});

test('draws again while older ink is still on the screen', async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  await input.drag([200, 200], [300, 260], [400, 200]);
  const one = await inkPixels(overlay);
  await input.key('Escape');
  await app.startDrawing();
  await input.drag([200, 400], [300, 460], [400, 400]);
  expect(await inkPixels(overlay)).toBeGreaterThan(one * 1.8);
});

test('gives the desktop back when the overlay crashes or is closed', async ({ launch }) => {
  const bystander = new BystanderWindow('400x300+100+100');
  try {
    const app = await launch();
    const toolbar = await app.page('toolbar');
    const overlay = await app.startDrawing();
    await input.drag([200, 200], [300, 260], [400, 200]);
    const ink = await inkPixels(overlay);
    await app.electron.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('/overlay/'))
        ?.close();
    });
    await expect(toolbar.getByRole('button', { name: 'Start drawing' })).toBeVisible();
    expect(await inkPixels(overlay)).toBe(ink);

    await app.startDrawing();
    await app.electron.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('/overlay/'))
        ?.webContents.forcefullyCrashRenderer();
    });
    await expect(toolbar.getByRole('button', { name: 'Start drawing' })).toBeVisible();
    await input.click(300, 250);
    expect(bystander.clicks).toBe(1);

    await input.key('ctrl+alt+a');
    await expect.poll(async () => (await app.bounds('overlay'))?.isVisible).toBe(true);
  } finally {
    bystander.close();
  }
});

test('keeps labels in their boxes and joins the next box', async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  const field = overlay.locator('textarea');
  await input.key('r');
  await input.drag([200, 200], [300, 260], [360, 280]);
  await input.key('Return');
  await expect(field).toHaveAccessibleName('Label');
  await input.type('rope');
  await expect(field).toHaveValue('rope');
  await input.key('Return');
  await expect(field).toHaveCount(0);

  await input.key('c');
  await input.drag([280, 240], [400, 240], [600, 240]);
  await expect(field).toBeFocused();
  await input.type('bat');
  // A click elsewhere keeps the label.
  await input.click(900, 600);
  await input.key('Escape');

  const toolbar = await app.page('toolbar');
  await toolbar.getByRole('button', { name: 'More' }).click();
  await toolbar.getByRole('button', { name: 'Copy diagram as Mermaid' }).click();
  await expect
    .poll(() => app.electron.evaluate(({ clipboard }) => clipboard.readText()))
    .toBe('```mermaid\nflowchart LR\n  n1["rope"]\n  n2["bat"]\n  n1 --> n2\n```\n');
});

test('changes colour and board from the keyboard, on any layout', async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  const state = () => overlay.evaluate(() => window.pup.getState());
  await input.key('3');
  await expect.poll(async () => (await state()).style.color).toBe(PALETTE[2]);
  await input.key('w');
  await expect(overlay.locator('body')).toHaveAttribute('data-board', 'white');
  await input.key('w');
  await expect(overlay.locator('body')).toHaveAttribute('data-board', 'none');
  await overlay.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ق', code: 'KeyR' })),
  );
  await expect.poll(async () => (await state()).tool).toBe('rectangle');
});

test('tidies a rough stroke when the mouse rests', async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  xdotool('mousemove', 200, 300, 'mousedown', 1);
  for (let x = 220; x <= 500; x += 20) xdotool('mousemove', x, 300 + ((x / 20) % 2) * 3);
  await overlay.waitForTimeout(700);
  xdotool('mouseup', 1);
  await overlay.waitForTimeout(200);
  const straight = await inkPixels(overlay);
  await input.key('ctrl+z');
  const rough = await inkPixels(overlay);
  expect(rough).toBeGreaterThan(0);
  expect(rough).not.toBe(straight);
  await input.key('ctrl+z');
  expect(await inkPixels(overlay)).toBe(0);
});

test('brings the toolbar back when the screen gets smaller', async ({ launch }) => {
  const app = await launch();
  await app.electron.evaluate(({ screen }) => {
    const smaller = { x: 0, y: 0, width: 1024, height: 600 };
    const display = { ...screen.getPrimaryDisplay(), workArea: smaller, bounds: smaller };
    screen.getDisplayMatching = () => display;
    screen.emit('display-metrics-changed', {}, display, ['bounds']);
  });
  await expect
    .poll(async () => {
      const bar = await app.bounds('toolbar');
      return bar && bar.x + bar.width <= 1024 && bar.y + bar.height <= 600;
    })
    .toBe(true);
});

test('keeps whiteboard drawings apart from the screen', async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  const toolbar = await app.page('toolbar');
  await input.drag([200, 200], [400, 200]);
  await toolbar.getByRole('button', { name: 'Board' }).click();
  await toolbar.getByRole('button', { name: 'Whiteboard' }).click();
  await expect(overlay.locator('body')).toHaveAttribute('data-board', 'white');
  expect(await inkPixels(overlay)).toBe(0);
  const size = await overlay.evaluate(() => [innerWidth, innerHeight] as const);
  expect(size[0]).toBeGreaterThanOrEqual(1600);
  expect(size[1]).toBeGreaterThanOrEqual(900);
  await input.key('Escape');
  await expect(overlay.locator('body')).toHaveAttribute('data-board', 'none');
  expect(await inkPixels(overlay)).toBeGreaterThan(500);
});

test('fading ink disappears by itself and then frees the overlay', async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  await input.key('f');
  await input.drag([200, 200], [300, 260], [400, 200]);
  await input.key('Escape');
  expect(await inkPixels(overlay)).toBeGreaterThan(500);
  await expect.poll(async () => (await app.bounds('overlay'))?.isVisible).toBe(false);
});

test('moves, collapses and remembers the toolbar', async ({ launch }) => {
  const first = await launch();
  const paw = () => first.toolbarPoint((page) => page.getByTitle('Drag to move'));
  const [x, y] = await paw();
  await input.drag([x, y], [x + 60, y - 100], [x + 100, y - 500]);
  const [movedX, movedY] = await paw();
  expect(Math.abs(movedX - (x + 100))).toBeLessThanOrEqual(1);
  expect(Math.abs(movedY - (y - 500))).toBeLessThanOrEqual(1);
  const after = await first.bounds('toolbar');
  const toolbar = await first.page('toolbar');
  await toolbar.getByRole('button', { name: 'More' }).click();
  await toolbar.getByRole('button', { name: 'Collapse toolbar' }).click();
  await expect.poll(async () => (await first.bounds('toolbar'))?.width).toBeLessThan(500);
  await first.close();

  const second = await launch();
  await expect.poll(async () => (await second.bounds('toolbar'))?.width).toBeLessThan(500);
  expect(await second.bounds('toolbar')).toMatchObject({ x: after?.x, y: after?.y });
});

test.describe('screenshots', () => {
  const readPng = (app: RunningApp, file: string) =>
    app.electron.evaluate(async ({ nativeImage, clipboard }, path) => {
      const image = nativeImage.createFromPath(path);
      const { width, height } = image.getSize();
      const bitmap = image.toBitmap();
      let ink = 0;
      for (let i = 0; i < bitmap.length; i += 4) {
        const [blue = 0, green = 0, red = 0] = bitmap.subarray(i, i + 3);
        if (red > 230 && green < 90 && blue < 90) ink++;
      }
      return { width, height, ink, isCopied: await clipboard.has('image/png') };
    }, file);

  const shots = (folder: string) => readdirSync(folder).filter((name) => name.endsWith('.png'));

  for (const scale of [1, 2]) {
    test(`include the ink at full resolution at ${scale}x scaling`, async ({ launch, profile }) => {
      const folder = join(profile, 'shots');
      mkdirSync(folder);
      writeFileSync(
        join(profile, 'settings.json'),
        JSON.stringify({ ...DEFAULT_SETTINGS, screenshotFolder: folder }),
      );
      const app = await launch(`--force-device-scale-factor=${scale}`);
      const overlay = await app.startDrawing();
      expect(await overlay.evaluate(() => devicePixelRatio)).toBe(scale);
      await input.drag([200, 200], [300, 260], [400, 200]);

      await input.key('ctrl+alt+s');
      await input.drag([150, 150], [300, 250], [450, 350]);
      await expect.poll(() => shots(folder).length).toBe(1);
      const region = await readPng(app, join(folder, shots(folder)[0] ?? ''));
      expect(region).toMatchObject({ width: 300, height: 200, isCopied: true });
      expect(region.ink).toBeGreaterThan(500);

      const toolbar = await app.page('toolbar');
      await toolbar.evaluate(() => {
        window.pup.send({ type: 'screenshot', target: 'full' });
      });
      await expect.poll(() => shots(folder).length).toBe(2);
      const full = shots(folder).map((name) => join(folder, name));
      const sizes = await Promise.all(full.map((file) => readPng(app, file)));
      expect(sizes.map(({ width, height }) => `${width}x${height}`)).toContain('1600x900');
    });
  }

  test('work while older ink is on the screen, and a hotkey cancels them', async ({ launch }) => {
    const app = await launch();
    const overlay = await app.startDrawing();
    await input.drag([200, 200], [300, 260], [400, 200]);
    await input.key('Escape');
    const picker = overlay.locator('.region');
    for (const key of ['ctrl+alt+a', 'ctrl+alt+s', 'Escape']) {
      await input.key('ctrl+alt+s');
      await expect(picker).toBeVisible();
      await input.key(key);
      await expect(picker).toHaveCount(0);
      await expect.poll(async () => (await app.bounds('toolbar'))?.isVisible).toBe(true);
    }
    expect(await inkPixels(overlay)).toBeGreaterThan(500);
  });

  test('can be cancelled', async ({ launch }) => {
    const app = await launch();
    await input.key('ctrl+alt+s');
    const overlay = await app.page('overlay');
    await expect(overlay.locator('.region')).toBeVisible();
    await input.key('Escape');
    await expect(overlay.locator('.region')).toHaveCount(0);
    await expect.poll(async () => (await app.bounds('overlay'))?.isVisible).toBe(false);
  });
});

test.describe('hotkeys', () => {
  test('can be changed, and the change survives a restart', async ({ launch }) => {
    const first = await launch('--settings');
    const settings = await first.page('settings');
    await settings.getByRole('button', { name: 'Start or stop drawing', exact: true }).click();
    await settings.keyboard.press('Control+Alt+KeyK');
    await expect(settings.getByText('Ctrl + Alt + K')).toBeVisible();
    expect(first.settings().hotkeys.toggleDraw).toBe('Control+Alt+K');
    await first.close();

    const second = await launch();
    await input.key('ctrl+alt+a');
    expect(await second.bounds('overlay')).toBeNull();
    await input.key('ctrl+alt+k');
    await expect.poll(async () => (await second.bounds('overlay'))?.isVisible).toBe(true);
  });

  test('explain themselves when they are taken or used twice', async ({ launch }) => {
    const app = await launch('--settings');
    const settings = await app.page('settings');
    const record = async (name: string, keys: string) => {
      await settings.getByRole('button', { name, exact: true }).click();
      await settings.keyboard.press(keys);
    };
    await record('Clear all', 'Control+Alt+KeyA');
    await expect(settings.getByRole('alert')).toContainText('Another action');
    // Openbox uses this one to switch desktops.
    await record('Clear all', 'Control+Alt+ArrowLeft');
    await expect(settings.getByRole('alert')).toContainText('another app already uses');
    const toolbar = await app.page('toolbar');
    await toolbar.getByRole('button', { name: 'More' }).click();
    await expect(toolbar.getByText("A hotkey isn't working")).toBeVisible();
  });
});

test('stays offline and rejects messages it does not expect', async ({
  launch,
  networkRequests,
}) => {
  const app = await launch('--settings');
  const overlay = await app.startDrawing();
  const toolbar = await app.page('toolbar');

  const outcomes = await toolbar.evaluate(async () => {
    const rejected = async (attempt: Promise<unknown>) =>
      attempt.then(
        () => false,
        () => true,
      );
    window.pup.send({ type: 'set-style', style: { width: 9999 } });
    window.pup.send({ type: 'set-tool', tool: 'constructor' } as unknown as AppCommand);
    window.pup.send(null as unknown as AppCommand);
    return {
      settingsFromToolbar: await rejected(window.pup.settings.get()),
      fetch: await rejected(fetch('https://example.com/')),
      tool: (await window.pup.getState()).tool,
      width: (await window.pup.getState()).style.width,
    };
  });
  expect(outcomes).toEqual({ settingsFromToolbar: true, fetch: true, tool: 'pen', width: 4 });

  const settings = await app.page('settings');
  const badPatch = await settings.evaluate(() =>
    window.pup.settings.update({ theme: 'pink' } as never).then(
      () => 'accepted',
      () => 'rejected',
    ),
  );
  expect(badPatch).toBe('rejected');

  await overlay.waitForTimeout(3000);
  expect(networkRequests).toEqual([]);
});

test('obeys commands from a second start', async ({ launch, profile }) => {
  const app = await launch();
  const run = (command: string) => {
    const isRoot = process.getuid?.() === 0;
    execFileSync(electronPath as unknown as string, [
      '.',
      `--user-data-dir=${profile}`,
      ...(isRoot ? ['--no-sandbox'] : []),
      command,
    ]);
  };
  run('--toggle-draw');
  await expect.poll(async () => (await app.bounds('overlay'))?.isVisible).toBe(true);
  run('--toggle-draw');
  await expect.poll(async () => (await app.bounds('overlay'))?.isVisible).toBe(false);
});

test('settings that cannot be read are backed up and replaced', async ({ launch, profile }) => {
  writeFileSync(join(profile, 'settings.json'), '{ not json');
  const app = await launch();
  expect((await app.bounds('toolbar'))?.isVisible).toBe(true);
  expect(readFileSync(join(profile, 'settings.json.broken'), 'utf8')).toBe('{ not json');
});
