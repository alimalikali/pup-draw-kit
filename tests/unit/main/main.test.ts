import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isWaylandSession, parseCommands, xwaylandArguments } from '../../../src/main/cli';
import { HotkeyManager } from '../../../src/main/hotkeys';
import {
  accelerator,
  commandSchema,
  diagramSchema,
  regionSchema,
  settingsFileSchema,
  settingsPatchSchema,
} from '../../../src/main/schemas';
import { cropFor, screenshotName } from '../../../src/main/screenshotGeometry';
import { SettingsStore } from '../../../src/main/settingsStore';
import {
  defaultPosition,
  keepInside,
  edgePosition,
  popoverSide,
  resizeFrom,
} from '../../../src/main/toolbarPlacement';
import { shortcutKey, toolForKey } from '../../../src/renderer/overlay/keys';
import { formatAccelerator, toAccelerator } from '../../../src/shared/accelerator';
import type { HotkeyAction } from '../../../src/shared/model';
import { DEFAULT_SETTINGS } from '../../../src/shared/model';

describe('command line', () => {
  it('reads known commands and ignores everything else', () => {
    expect(
      parseCommands(['/usr/bin/pup', '--no-sandbox', '--toggle-draw', '--constructor', '--quit']),
    ).toEqual([{ type: 'toggle-draw' }, { type: 'quit' }]);
  });

  it('only names commands that the schema accepts', () => {
    const all = ['--toggle-draw', '--clear', '--undo', '--redo', '--screenshot'];
    for (const command of parseCommands([...all, '--screenshot-full', '--settings', '--quit'])) {
      expect(commandSchema.safeParse(command).success).toBe(true);
    }
  });

  it('recognises a Wayland session behind XWayland', () => {
    expect(isWaylandSession({ XDG_SESSION_TYPE: 'wayland' })).toBe(true);
    expect(isWaylandSession({ XDG_SESSION_TYPE: 'x11' })).toBe(false);
  });

  it('restarts in XWayland once, and only where that helps', () => {
    const wayland = { XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' };
    expect(xwaylandArguments('linux', ['pup', '--clear'], wayland)).toEqual([
      '--clear',
      '--ozone-platform=x11',
    ]);
    expect(xwaylandArguments('linux', ['pup', '--ozone-platform=x11'], wayland)).toBeNull();
    expect(xwaylandArguments('linux', ['pup', '--ozone-platform=wayland'], wayland)).toBeNull();
    expect(xwaylandArguments('linux', ['pup'], { ...wayland, DISPLAY: '' })).toBeNull();
    expect(xwaylandArguments('linux', ['pup'], { XDG_SESSION_TYPE: 'x11' })).toBeNull();
    expect(xwaylandArguments('win32', ['pup'], wayland)).toBeNull();
  });
});

describe('hotkeys', () => {
  const setup = (refused: readonly string[] = []) => {
    const bound = new Map<string, () => void>();
    const run = vi.fn<(action: HotkeyAction) => void>();
    const manager = new HotkeyManager(
      {
        register: (keys, callback) => {
          if (keys === 'throws') throw new Error('Invalid accelerator');
          if (refused.includes(keys)) return false;
          bound.set(keys, callback);
          return true;
        },
        unregister: (keys) => bound.delete(keys),
      },
      run,
    );
    return { bound, run, manager };
  };

  it('binds each hotkey to its action and replaces old ones', () => {
    const { bound, run, manager } = setup();
    expect(manager.apply(DEFAULT_SETTINGS.hotkeys)).toEqual({});
    bound.get('Control+Alt+X')?.();
    expect(run).toHaveBeenCalledWith('clear');
    manager.apply({ toggleDraw: 'F9', clear: null, screenshot: null, screenshotFull: null });
    expect([...bound.keys()]).toEqual(['F9']);
    manager.release();
    expect(bound.size).toBe(0);
  });

  it('explains duplicates, refusals and errors without losing the rest', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { bound, manager } = setup(['F10']);
    const problems = manager.apply({
      toggleDraw: 'F9',
      clear: 'F9',
      screenshot: 'F10',
      screenshotFull: 'throws',
    });
    expect(Object.keys(problems).sort()).toEqual(['clear', 'screenshot', 'screenshotFull']);
    expect(problems.clear).toContain('Another action');
    expect(manager.problems).toBe(problems);
    expect([...bound.keys()]).toEqual(['F9']);
  });
});

describe('keys while drawing', () => {
  it.each([
    ['r', 'KeyR', 'r'],
    ['R', 'KeyR', 'r'],
    ['ق', 'KeyR', 'r'],
    ['я', 'KeyZ', 'z'],
    ['१', 'Digit1', '1'],
    ['z', 'KeyY', 'z'],
    ['é', 'Slash', 'é'],
    ['Enter', 'Enter', 'enter'],
  ])('reads %s on %s as %s', (key, code, expected) => {
    expect(shortcutKey({ key, code })).toBe(expected);
  });

  it('finds tools by letter', () => {
    expect(toolForKey('r')).toBe('rectangle');
    expect(toolForKey('w')).toBeUndefined();
  });
});

describe('accelerators', () => {
  const press = (code: string, keys: Partial<Record<'ctrl' | 'alt' | 'shift' | 'meta', true>>) => ({
    code,
    ctrlKey: keys.ctrl ?? false,
    altKey: keys.alt ?? false,
    shiftKey: keys.shift ?? false,
    metaKey: keys.meta ?? false,
  });

  it.each([
    ['KeyA', { ctrl: true, alt: true }, 'Control+Alt+A'],
    ['Digit1', { shift: true, meta: true }, 'Shift+Super+1'],
    ['F9', {}, 'F9'],
    ['PrintScreen', {}, 'PrintScreen'],
    ['ArrowLeft', { ctrl: true }, 'Control+Left'],
    ['Backslash', { ctrl: true }, 'Control+\\'],
  ] as const)('turns %s into a valid accelerator', (code, keys, expected) => {
    const result = toAccelerator(press(code, keys), 'linux');
    expect(result).toBe(expected);
    expect(accelerator.safeParse(result).success).toBe(true);
  });

  it('waits for a real key and refuses plain letters', () => {
    expect(toAccelerator(press('ControlLeft', { ctrl: true }), 'linux')).toBeNull();
    expect(toAccelerator(press('KeyA', {}), 'linux')).toBeNull();
    expect(toAccelerator(press('KeyA', { meta: true }), 'darwin')).toBe('Command+A');
    expect(accelerator.safeParse('A').success).toBe(false);
  });

  it('reads well', () => {
    expect(formatAccelerator('Control+Alt+A')).toBe('Ctrl + Alt + A');
  });
});

describe('message schemas', () => {
  it.each([
    null,
    'quit',
    { type: 'nope' },
    { type: 'quit', extra: 1 },
    { type: 'set-tool', tool: 'laserbeam' },
    { type: 'set-style', style: { color: 'red; background: url(x)' } },
    { type: 'set-style', style: { width: Number.POSITIVE_INFINITY } },
  ])('rejects %j as a command', (message) => {
    expect(commandSchema.safeParse(message).success).toBe(false);
  });

  it('rejects empty and endless regions', () => {
    const region = (w: number) => ({ type: 'region', rect: { x: 0, y: 0, w, h: 10 } });
    expect(regionSchema.safeParse(region(10)).success).toBe(true);
    expect(regionSchema.safeParse(region(0)).success).toBe(false);
    expect(regionSchema.safeParse(region(Number.NaN)).success).toBe(false);
  });

  it('limits the size of a copied diagram', () => {
    expect(diagramSchema.safeParse('flowchart LR').success).toBe(true);
    expect(diagramSchema.safeParse('').success).toBe(false);
    expect(diagramSchema.safeParse('x'.repeat(200_001)).success).toBe(false);
  });

  it('never lets a window choose the screenshot folder itself', () => {
    expect(settingsPatchSchema.safeParse({ screenshotFolder: '/etc' }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ hotkeys: { clear: null } }).success).toBe(true);
  });

  it('keeps the good parts of a damaged settings file', () => {
    expect(settingsFileSchema.parse({})).toEqual(DEFAULT_SETTINGS);
    expect(
      settingsFileSchema.parse({ theme: 'dark', fadeSeconds: -4, hotkeys: { clear: 'F8' } }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      theme: 'dark',
      hotkeys: { ...DEFAULT_SETTINGS.hotkeys, clear: 'F8' },
    });
  });
});

describe('settings store', () => {
  let folder: string;
  let file: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'pup-settings-'));
    file = join(folder, 'nested', 'settings.json');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(folder, { recursive: true, force: true });
  });

  it('starts with defaults and remembers changes', () => {
    const store = new SettingsStore(file);
    expect(store.current).toEqual(DEFAULT_SETTINGS);
    store.update({ theme: 'dark' });
    expect(new SettingsStore(file).current.theme).toBe('dark');
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it('backs up a file it cannot read', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = join(folder, 'settings.json');
    writeFileSync(broken, 'oops');
    expect(new SettingsStore(broken).current).toEqual(DEFAULT_SETTINGS);
    expect(readFileSync(`${broken}.broken`, 'utf8')).toBe('oops');
  });

  it('keeps working when the disk refuses a write', () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeFileSync(join(folder, 'blocker'), '');
    const store = new SettingsStore(join(folder, 'blocker', 'settings.json'));
    expect(store.update({ theme: 'light' }).theme).toBe('light');
    expect(report).toHaveBeenCalled();
  });
});

describe('screenshot geometry', () => {
  it('scales a region on a second display to image pixels', () => {
    const captured = { x: 1920, y: 0, w: 1280, h: 720 };
    const wanted = { x: 2020, y: 50, w: 200, h: 100 };
    expect(cropFor({ w: 2560, h: 1440 }, captured, wanted)).toEqual({
      x: 200,
      y: 100,
      width: 400,
      height: 200,
    });
  });

  it('never leaves the image', () => {
    const captured = { x: 0, y: 0, w: 100, h: 100 };
    expect(cropFor({ w: 100, h: 100 }, captured, { x: -20, y: 90, w: 500, h: 50 })).toEqual({
      x: 0,
      y: 90,
      width: 100,
      height: 10,
    });
    expect(cropFor({ w: 100, h: 100 }, captured, { x: 400, y: 400, w: 5, h: 5 })).toMatchObject({
      width: 1,
      height: 1,
    });
  });

  it('names files so that they sort by time', () => {
    const date = new Date(2026, 0, 5, 9, 3, 7);
    expect(screenshotName(date)).toBe('Pup Draw Kit 2026-01-05 at 09.03.07.png');
    expect(screenshotName(date, 2)).toBe('Pup Draw Kit 2026-01-05 at 09.03.07 (2).png');
  });
});

describe('toolbar placement', () => {
  const area = { x: 0, y: 30, w: 1600, h: 870 };
  const size = { w: 600, h: 50 };

  it('starts at the bottom centre, inside the work area', () => {
    const position = defaultPosition(area, size);
    expect(position).toEqual({ x: 500, y: 826 });
    expect(keepInside({ x: -50, y: 5000, ...size }, area)).toEqual({ x: 0, y: 850, ...size });
  });

  it('snaps a turned bar to the nearest edge', () => {
    const wide = { w: 600, h: 50 };
    const tall = { w: 50, h: 600 };
    const at = (x: number, y: number) => ({ x: area.x + x, y: area.y + y, ...wide });
    const left = edgePosition(at(0, 300), area, tall, 'vertical');
    const right = edgePosition(at(area.w - 600, 300), area, tall, 'vertical');
    expect(left.x - area.x).toBe(area.x + area.w - (right.x + tall.w));
    expect(left.x).toBeLessThan(right.x);
    const top = edgePosition(at(0, 0), area, wide, 'horizontal');
    const bottom = edgePosition(at(0, area.h - 50), area, wide, 'horizontal');
    expect(top.y - area.y).toBe(area.y + area.h - (bottom.y + wide.h));
    expect(top.y).toBeLessThan(bottom.y);
  });

  it('opens popovers towards the middle and keeps the bar still', () => {
    const bar = { x: 500, y: 826, ...size };
    expect(popoverSide(bar, area, 'horizontal')).toBe('before');
    expect(popoverSide(bar, area, 'vertical')).toBe('after');
    const grown = resizeFrom(bar, { w: 600, h: 200 }, 'before', 'horizontal');
    expect(grown.y + grown.h).toBe(bar.y + bar.h);
    const wider = resizeFrom(bar, { w: 700, h: 50 }, 'before', 'vertical');
    expect(wider.x + wider.w).toBe(bar.x + bar.w);
    expect(resizeFrom(bar, { w: 10, h: 10 }, 'after', 'horizontal')).toMatchObject({ x: 500 });
  });
});
