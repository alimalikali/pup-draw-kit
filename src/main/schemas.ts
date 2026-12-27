import { z } from 'zod';
import { TOOLS } from '../engine';
import type {
  AppCommand,
  DragPhase,
  OverlayStatus,
  RegionResult,
  Settings,
  SettingsPatch,
} from '../shared/model';
import { DEFAULT_SETTINGS } from '../shared/model';

const finite = z.number().finite();
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const orientation = z.enum(['horizontal', 'vertical']);
const theme = z.enum(['system', 'light', 'dark']);
const fadeSeconds = z.number().min(1).max(30);

const MODIFIER = '(?:Control|Alt|Shift|Super|Command)';
const KEY =
  "(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|Delete|PrintScreen|[-=\\[\\];',./`\\\\])";

/** Letters need a modifier. Function keys and Print Screen may stand alone. */
export const accelerator = z
  .string()
  .max(60)
  .regex(new RegExp(`^(?:(?:${MODIFIER}\\+)+${KEY}|F(?:[1-9]|1[0-9]|2[0-4])|PrintScreen)$`));

const hotkey = accelerator.nullable();

export const commandSchema: z.ZodType<AppCommand> = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('toggle-draw') }),
  z.strictObject({ type: z.literal('set-mode'), mode: z.enum(['draw', 'click-through']) }),
  z.strictObject({ type: z.literal('set-tool'), tool: z.enum(TOOLS) }),
  z.strictObject({
    type: z.literal('set-style'),
    style: z.strictObject({
      color: color.exactOptional(),
      width: z.number().min(1).max(40).exactOptional(),
      opacity: z.number().min(0.1).max(1).exactOptional(),
    }),
  }),
  z.strictObject({ type: z.literal('set-board'), board: z.enum(['none', 'white', 'black']) }),
  z.strictObject({ type: z.literal('toggle-board') }),
  z.strictObject({ type: z.literal('copy-diagram') }),
  z.strictObject({ type: z.literal('undo') }),
  z.strictObject({ type: z.literal('redo') }),
  z.strictObject({ type: z.literal('clear') }),
  z.strictObject({ type: z.literal('screenshot'), target: z.enum(['region', 'full']) }),
  z.strictObject({ type: z.literal('set-collapsed'), collapsed: z.boolean() }),
  z.strictObject({ type: z.literal('set-orientation'), orientation }),
  z.strictObject({ type: z.literal('pause-hotkeys'), paused: z.boolean() }),
  z.strictObject({ type: z.literal('open-settings') }),
  z.strictObject({ type: z.literal('quit') }),
]);

export const overlayStatusSchema: z.ZodType<OverlayStatus> = z.strictObject({
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  isEmpty: z.boolean(),
  isBusy: z.boolean(),
  hasDiagram: z.boolean(),
});

export const diagramSchema = z.string().min(1).max(200_000);

export const regionSchema: z.ZodType<RegionResult> = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('region'),
    rect: z.strictObject({ x: finite, y: finite, w: finite.positive(), h: finite.positive() }),
  }),
  z.strictObject({ type: z.literal('full') }),
  z.strictObject({ type: z.literal('cancelled') }),
]);

export const toolbarSizeSchema = z.strictObject({
  w: z.number().min(1).max(4000),
  h: z.number().min(1).max(4000),
});

export const dragPhaseSchema: z.ZodType<DragPhase> = z.enum(['start', 'move', 'end']);

export const settingsPatchSchema: z.ZodType<SettingsPatch> = z.strictObject({
  hotkeys: z
    .strictObject({
      toggleDraw: hotkey.exactOptional(),
      clear: hotkey.exactOptional(),
      screenshot: hotkey.exactOptional(),
      screenshotFull: hotkey.exactOptional(),
    })
    .exactOptional(),
  theme: theme.exactOptional(),
  fadeSeconds: fadeSeconds.exactOptional(),
});

const { hotkeys, toolbar } = DEFAULT_SETTINGS;

/** Reads a settings file field by field, so one bad value never discards the others. */
export const settingsFileSchema: z.ZodType<Settings> = z.object({
  hotkeys: z
    .object({
      toggleDraw: hotkey.catch(hotkeys.toggleDraw),
      clear: hotkey.catch(hotkeys.clear),
      screenshot: hotkey.catch(hotkeys.screenshot),
      screenshotFull: hotkey.catch(hotkeys.screenshotFull),
    })
    .catch(hotkeys),
  theme: theme.catch(DEFAULT_SETTINGS.theme),
  screenshotFolder: z.string().min(1).nullable().catch(DEFAULT_SETTINGS.screenshotFolder),
  fadeSeconds: fadeSeconds.catch(DEFAULT_SETTINGS.fadeSeconds),
  knowsBasics: z.boolean().catch(DEFAULT_SETTINGS.knowsBasics),
  toolbar: z
    .object({
      orientation: orientation.catch(toolbar.orientation),
      collapsed: z.boolean().catch(toolbar.collapsed),
      position: z.object({ x: finite, y: finite }).nullable().catch(toolbar.position),
    })
    .catch(toolbar),
});
