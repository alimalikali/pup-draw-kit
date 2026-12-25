import { join } from 'node:path';
import { app, session } from 'electron';
import { parseCommands, xwaylandArguments } from './cli';
import { AppController } from './controller';
import { lockDownApp, secureSession } from './security';
import { SettingsStore } from './settingsStore';

function restartInXwayland(args: string[]): void {
  // An AppImage unmounts its files on exit, so it has to be started again from the image itself.
  const execPath = process.env['APPIMAGE'];
  app.releaseSingleInstanceLock();
  app.relaunch({ args, ...(execPath && { execPath }) });
  app.exit(0);
}

function start(): void {
  lockDownApp();
  let controller: AppController | null = null;
  const pending = parseCommands(process.argv);

  app.on('second-instance', (_event, argv) => {
    const commands = parseCommands(argv);
    if (!controller) pending.push(...commands);
    for (const command of commands) controller?.dispatch(command);
  });
  // The app lives in the tray and toolbar, so closing the settings window must not end it.
  app.on('window-all-closed', () => undefined);
  app.on('will-quit', () => {
    controller?.dispose();
  });

  void app.whenReady().then(() => {
    if (process.platform === 'darwin') app.dock?.hide();
    secureSession(session.defaultSession);
    controller = new AppController(
      new SettingsStore(join(app.getPath('userData'), 'settings.json')),
    );
    for (const command of pending) controller.dispatch(command);
  });
}

// Ask for the lock first: a command sent to a running app then takes one start instead of two.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const args = xwaylandArguments(process.platform, process.argv, process.env);
  if (args) restartInXwayland(args);
  else start();
}
