import { Menu, nativeImage, Tray } from 'electron';
import icon from '../../build/tray.png?asset';
import type { AppCommand, Hotkeys, Mode } from '../shared/model';

/** The tray icon. Some Linux desktops have no tray, so everything here is also elsewhere. */
export class AppTray {
  readonly #tray: Tray;
  #signature = '';

  constructor(private readonly dispatch: (command: AppCommand) => void) {
    this.#tray = new Tray(nativeImage.createFromPath(icon));
    this.#tray.setToolTip('Pup Draw Kit');
    this.#tray.on('click', () => {
      dispatch({ type: 'toggle-draw' });
    });
  }

  update(mode: Mode, hotkeys: Hotkeys): void {
    const signature = JSON.stringify([mode, hotkeys]);
    if (signature === this.#signature) return;
    this.#signature = signature;
    const item = (label: string, command: AppCommand, accelerator: string | null = null) => ({
      label,
      ...(accelerator && { accelerator, registerAccelerator: false }),
      click: () => {
        this.dispatch(command);
      },
    });
    this.#tray.setContextMenu(
      Menu.buildFromTemplate([
        item(
          mode === 'draw' ? 'Stop drawing' : 'Start drawing',
          { type: 'toggle-draw' },
          hotkeys.toggleDraw,
        ),
        item('Clear all', { type: 'clear' }, hotkeys.clear),
        { type: 'separator' },
        item('Screenshot a region', { type: 'screenshot', target: 'region' }, hotkeys.screenshot),
        item(
          'Screenshot full screen',
          { type: 'screenshot', target: 'full' },
          hotkeys.screenshotFull,
        ),
        { type: 'separator' },
        item('Settings', { type: 'open-settings' }),
        item('Quit', { type: 'quit' }),
      ]),
    );
  }

  destroy(): void {
    this.#tray.destroy();
  }
}
