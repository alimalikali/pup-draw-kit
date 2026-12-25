import { useEffect, useState } from 'react';
import type { HotkeyAction, SettingsPatch, SettingsView, Theme } from '../../shared/model';
import { HOTKEY_ACTIONS } from '../../shared/model';
import { HotkeyField } from './HotkeyField';

const { pup } = window;

const HOTKEY_LABELS: Readonly<Record<HotkeyAction, string>> = {
  toggleDraw: 'Start or stop drawing',
  clear: 'Clear all',
  screenshot: 'Screenshot a region',
  screenshotFull: 'Screenshot full screen',
};

const FADE_OPTIONS = [1, 2, 3, 5, 10] as const;

export function SettingsForm() {
  const [view, setView] = useState<SettingsView | null>(null);
  useEffect(() => {
    void pup.settings.get().then(setView);
  }, []);
  if (!view) return null;

  const { settings, problems, platform } = view;
  const update = (patch: SettingsPatch): void => {
    void pup.settings.update(patch).then(setView);
  };

  return (
    <main>
      <h1>Settings</h1>
      <section>
        <h2>Hotkeys</h2>
        {HOTKEY_ACTIONS.map((action) => (
          <HotkeyField
            key={action}
            label={HOTKEY_LABELS[action]}
            value={settings.hotkeys[action]}
            problem={problems[action]}
            platform={platform}
            onChange={(accelerator) => {
              update({ hotkeys: { [action]: accelerator } });
            }}
          />
        ))}
        {platform === 'linux' && (
          <div className="field">
            <p className="field__note">
              If a hotkey does nothing on Wayland, add a shortcut in your desktop&apos;s keyboard
              settings that runs <code>pup-draw-kit --toggle-draw</code>. You can also use{' '}
              <code>--clear</code>, <code>--screenshot</code> and <code>--screenshot-full</code>.
            </p>
          </div>
        )}
      </section>
      <section>
        <h2>Drawing</h2>
        <label className="field">
          Fading ink disappears after
          <select
            value={settings.fadeSeconds}
            onChange={(event) => {
              update({ fadeSeconds: Number(event.target.value) });
            }}
          >
            {FADE_OPTIONS.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds === 1 ? '1 second' : `${seconds} seconds`}
              </option>
            ))}
          </select>
        </label>
      </section>
      <section>
        <h2>Screenshots</h2>
        <div className="field">
          <span>
            Save in <span className="field__path">{view.screenshotFolder}</span>
          </span>
          <button
            type="button"
            className="control"
            onClick={() => {
              void pup.settings.chooseFolder().then(setView);
            }}
          >
            Choose folder
          </button>
        </div>
      </section>
      <section>
        <h2>Appearance</h2>
        <label className="field">
          Theme
          <select
            value={settings.theme}
            onChange={(event) => {
              update({ theme: event.target.value as Theme });
            }}
          >
            <option value="system">Same as system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </section>
    </main>
  );
}
