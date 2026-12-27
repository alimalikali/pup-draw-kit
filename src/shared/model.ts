import type { Rect, Style, ToolId } from '../engine';

export type Mode = 'draw' | 'click-through';
export type Board = 'none' | 'white' | 'black';
export type Orientation = 'horizontal' | 'vertical';
export type Theme = 'system' | 'light' | 'dark';
/** Where toolbar popovers open: above or left of the bar, or below or right of it. */
export type PopoverSide = 'before' | 'after';
export type ScreenshotTarget = 'region' | 'full';

export const HOTKEY_ACTIONS = ['toggleDraw', 'clear', 'screenshot', 'screenshotFull'] as const;
export type HotkeyAction = (typeof HOTKEY_ACTIONS)[number];
/** An Electron accelerator per action, or null when the action has no hotkey. */
export type Hotkeys = Readonly<Record<HotkeyAction, string | null>>;
export type HotkeyProblems = Readonly<Partial<Record<HotkeyAction, string>>>;

export interface Settings {
  readonly hotkeys: Hotkeys;
  readonly theme: Theme;
  /** Null means the system's Pictures folder. */
  readonly screenshotFolder: string | null;
  readonly fadeSeconds: number;
  /** Set after the first time someone starts and stops drawing. Until then a hint shows how. */
  readonly knowsBasics: boolean;
  readonly toolbar: {
    readonly orientation: Orientation;
    readonly collapsed: boolean;
    readonly position: { readonly x: number; readonly y: number } | null;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  hotkeys: {
    toggleDraw: 'Control+Alt+A',
    clear: 'Control+Alt+X',
    screenshot: 'Control+Alt+S',
    screenshotFull: null,
  },
  theme: 'system',
  screenshotFolder: null,
  fadeSeconds: 3,
  knowsBasics: false,
  toolbar: { orientation: 'horizontal', collapsed: false, position: null },
};

export interface AppState {
  readonly mode: Mode;
  readonly tool: ToolId;
  readonly style: Style;
  readonly board: Board;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** True while something is being drawn or typed. */
  readonly isBusy: boolean;
  readonly hasDiagram: boolean;
  readonly knowsBasics: boolean;
  readonly fadeSeconds: number;
  readonly orientation: Orientation;
  readonly collapsed: boolean;
  readonly popoverSide: PopoverSide;
  readonly hotkeys: Hotkeys;
  readonly hasHotkeyProblem: boolean;
}

export type AppCommand =
  | { readonly type: 'toggle-draw' }
  | { readonly type: 'set-mode'; readonly mode: Mode }
  | { readonly type: 'set-tool'; readonly tool: ToolId }
  | { readonly type: 'set-style'; readonly style: Partial<Style> }
  | { readonly type: 'set-board'; readonly board: Board }
  /** Switches between the screen and the board that was used last. */
  | { readonly type: 'toggle-board' }
  /** Copies connected shapes as Mermaid text. */
  | { readonly type: 'copy-diagram' }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }
  | { readonly type: 'clear' }
  | { readonly type: 'screenshot'; readonly target: ScreenshotTarget }
  | { readonly type: 'set-collapsed'; readonly collapsed: boolean }
  | { readonly type: 'set-orientation'; readonly orientation: Orientation }
  /** Lets the settings window record keys that are already bound to an action. */
  | { readonly type: 'pause-hotkeys'; readonly paused: boolean }
  | { readonly type: 'open-settings' }
  | { readonly type: 'quit' };

export type OverlayAction = 'undo' | 'redo' | 'clear' | 'cancel' | 'select-region' | 'copy-diagram';

export interface OverlayStatus {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** True when no ink is left on the screen page, so the overlay can be hidden. */
  readonly isEmpty: boolean;
  /** True during a gesture, when the overlay must not lose the pointer. */
  readonly isBusy: boolean;
  /** True when shapes are joined by connectors, so there is a diagram to copy. */
  readonly hasDiagram: boolean;
}

export type RegionResult =
  | { readonly type: 'region'; readonly rect: Rect }
  | { readonly type: 'full' }
  | { readonly type: 'cancelled' };

export type DragPhase = 'start' | 'move' | 'end';

export interface SettingsPatch {
  readonly hotkeys?: Partial<Hotkeys>;
  readonly theme?: Theme;
  readonly fadeSeconds?: number;
}

export interface SettingsView {
  readonly settings: Settings;
  readonly problems: HotkeyProblems;
  readonly screenshotFolder: string;
  readonly platform: string;
}

export const PALETTE = [
  '#ff3b30',
  '#ff9f0a',
  '#ffd60a',
  '#30d158',
  '#0a84ff',
  '#bf5af2',
  '#ffffff',
  '#1c1c1e',
] as const;

export const WIDTHS = [2, 4, 8, 14] as const;
export const OPACITIES = [1, 0.7, 0.4] as const;

/** Single-key shortcuts that work while the overlay has focus. */
export const TOOL_KEYS: Readonly<Record<ToolId, string>> = {
  select: 'v',
  pen: 'p',
  highlighter: 'h',
  eraser: 'e',
  text: 't',
  line: 'l',
  arrow: 'a',
  connector: 'c',
  rectangle: 'r',
  ellipse: 'o',
  diamond: 'd',
  laser: 'z',
  fade: 'f',
};

export const BOARD_KEY = 'w';
/** Colours are picked with 1 to 8, in the order of the palette. */
export const colorKey = (color: string): string =>
  String(PALETTE.findIndex((candidate) => candidate === color) + 1);
