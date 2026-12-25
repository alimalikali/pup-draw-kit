import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Settings } from '../shared/model';
import { DEFAULT_SETTINGS } from '../shared/model';
import { settingsFileSchema } from './schemas';

const isMissing = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

/** Keeps settings in one small JSON file. Writes go through a temporary file. */
export class SettingsStore {
  #current: Settings;

  constructor(private readonly file: string) {
    this.#current = this.#read();
  }

  get current(): Settings {
    return this.#current;
  }

  update(patch: Partial<Settings>): Settings {
    this.#current = { ...this.#current, ...patch };
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      writeFileSync(temporary, `${JSON.stringify(this.#current, null, 2)}\n`, { mode: 0o600 });
      renameSync(temporary, this.file);
    } catch (error) {
      console.error('Could not save settings:', error);
    }
    return this.#current;
  }

  #read(): Settings {
    try {
      return settingsFileSchema.parse(JSON.parse(readFileSync(this.file, 'utf8')));
    } catch (error) {
      if (!isMissing(error)) this.#keepBrokenFile(error);
      return DEFAULT_SETTINGS;
    }
  }

  #keepBrokenFile(reason: unknown): void {
    console.warn('Settings could not be read, so defaults are used:', reason);
    try {
      copyFileSync(this.file, `${this.file}.broken`);
    } catch (error) {
      console.warn('The unreadable settings file could not be backed up:', error);
    }
  }
}
