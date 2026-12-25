import type { HotkeyAction, HotkeyProblems, Hotkeys } from '../shared/model';
import { HOTKEY_ACTIONS } from '../shared/model';

export interface ShortcutRegistry {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

/** Binds hotkeys to actions and explains the ones that could not be bound. */
export class HotkeyManager {
  #registered: string[] = [];
  #problems: HotkeyProblems = {};

  constructor(
    private readonly registry: ShortcutRegistry,
    private readonly run: (action: HotkeyAction) => void,
  ) {}

  get problems(): HotkeyProblems {
    return this.#problems;
  }

  apply(hotkeys: Hotkeys): HotkeyProblems {
    this.release();
    const problems: Partial<Record<HotkeyAction, string>> = {};
    const taken = new Set<string>();
    for (const action of HOTKEY_ACTIONS) {
      const accelerator = hotkeys[action];
      if (accelerator === null) continue;
      if (taken.has(accelerator)) {
        problems[action] = 'Another action in this list already uses this hotkey.';
        continue;
      }
      taken.add(accelerator);
      if (this.#register(accelerator, action)) this.#registered.push(accelerator);
      else problems[action] = 'Your system or another app already uses this hotkey.';
    }
    this.#problems = problems;
    return problems;
  }

  release(): void {
    for (const accelerator of this.#registered) this.registry.unregister(accelerator);
    this.#registered = [];
  }

  #register(accelerator: string, action: HotkeyAction): boolean {
    try {
      return this.registry.register(accelerator, () => {
        this.run(action);
      });
    } catch (error) {
      console.warn(`Could not register ${accelerator}:`, error);
      return false;
    }
  }
}
