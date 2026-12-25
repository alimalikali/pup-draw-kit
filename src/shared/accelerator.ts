export interface KeyPress {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}

const NAMED_KEYS: Readonly<Record<string, string>> = {
  Space: 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
  Delete: 'Delete',
  PrintScreen: 'PrintScreen',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
};

const keyName = (code: string): string | null =>
  /^(?:Key([A-Z])|Digit([0-9])|(F(?:[1-9]|1[0-9]|2[0-4])))$/.exec(code)?.slice(1).find(Boolean) ??
  NAMED_KEYS[code] ??
  null;

/** The Electron accelerator for a key press, or null while only modifiers are held. */
export function toAccelerator(press: KeyPress, platform: string): string | null {
  const key = keyName(press.code);
  if (!key) return null;
  const modifiers = [
    press.ctrlKey && 'Control',
    press.altKey && 'Alt',
    press.shiftKey && 'Shift',
    press.metaKey && (platform === 'darwin' ? 'Command' : 'Super'),
  ].filter((name) => name !== false);
  const canStandAlone = /^F\d+$/.test(key) || key === 'PrintScreen';
  return modifiers.length > 0 || canStandAlone ? [...modifiers, key].join('+') : null;
}

export const formatAccelerator = (accelerator: string): string =>
  accelerator.replace('Control', 'Ctrl').replaceAll('+', ' + ');
