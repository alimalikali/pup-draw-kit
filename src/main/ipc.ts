import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { ipcMain } from 'electron';
import type { z } from 'zod';
import type { PageName } from './security';
import { isAppUrl } from './security';

type Sender = IpcMainEvent | IpcMainInvokeEvent;

/**
 * Registers IPC handlers that check who is calling and what was sent. A message from the wrong
 * window, a sub-frame or a foreign page is dropped, and so is one that doesn't match its schema.
 */
export class IpcRouter {
  constructor(private readonly roleOf: (webContentsId: number) => PageName | null) {}

  on<T>(
    channel: string,
    roles: readonly PageName[],
    schema: z.ZodType<T>,
    handler: (payload: T, senderId: number) => void,
  ): void {
    ipcMain.on(channel, (event, payload: unknown) => {
      const parsed = this.#check(event, channel, roles) ? schema.safeParse(payload) : null;
      if (parsed?.success) handler(parsed.data, event.sender.id);
      else if (parsed) console.warn(`Rejected an invalid message on ${channel}.`);
    });
  }

  handle<T, R>(
    channel: string,
    roles: readonly PageName[],
    schema: z.ZodType<T>,
    handler: (payload: T) => R | Promise<R>,
  ): void {
    ipcMain.handle(channel, (event, payload: unknown) => {
      if (!this.#check(event, channel, roles)) throw new Error('Not allowed');
      const parsed = schema.safeParse(payload);
      if (!parsed.success) throw new Error('Invalid message');
      return handler(parsed.data);
    });
  }

  #check(event: Sender, channel: string, roles: readonly PageName[]): boolean {
    const role = this.roleOf(event.sender.id);
    const frame = event.senderFrame;
    const isTrusted =
      role !== null &&
      roles.includes(role) &&
      frame !== null &&
      frame.parent === null &&
      isAppUrl(frame.url);
    if (!isTrusted) console.warn(`Rejected a message on ${channel} from an unexpected sender.`);
    return isTrusted;
  }
}
