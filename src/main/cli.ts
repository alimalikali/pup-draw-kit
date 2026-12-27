import type { AppCommand } from '../shared/model';

const COMMANDS: Readonly<Record<string, AppCommand>> = {
  '--toggle-draw': { type: 'toggle-draw' },
  '--clear': { type: 'clear' },
  '--undo': { type: 'undo' },
  '--redo': { type: 'redo' },
  '--screenshot': { type: 'screenshot', target: 'region' },
  '--screenshot-full': { type: 'screenshot', target: 'full' },
  '--settings': { type: 'open-settings' },
  '--quit': { type: 'quit' },
};

/** Commands named on a command line. Unknown arguments belong to Electron or Chromium. */
export const parseCommands = (argv: readonly string[]): AppCommand[] =>
  argv.flatMap((argument) => {
    const command = Object.hasOwn(COMMANDS, argument) ? COMMANDS[argument] : undefined;
    return command ? [command] : [];
  });

type Environment = Readonly<Record<string, string | undefined>>;

export const isWaylandSession = (env: Environment): boolean =>
  env['XDG_SESSION_TYPE'] === 'wayland' || Boolean(env['WAYLAND_DISPLAY']);

/**
 * Arguments to restart with when a Wayland session should go through XWayland, or null.
 * Native Wayland windows can't stay on top or choose their position, and Electron picks its
 * display backend before any app code runs, so a restart is the only way to switch.
 */
export function xwaylandArguments(
  platform: NodeJS.Platform,
  argv: readonly string[],
  env: Environment,
): string[] | null {
  const isChosen = argv.some((argument) => argument.startsWith('--ozone-platform'));
  if (platform !== 'linux' || !isWaylandSession(env) || !env['DISPLAY'] || isChosen) return null;
  return [...argv.slice(1), '--ozone-platform=x11'];
}
