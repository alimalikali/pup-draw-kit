# Contributing

Thanks for helping. For anything larger than a fix, please open an issue first so we can agree on
the approach.

## Checks

```sh
npm run check             # lint, types and unit tests
npm run test:e2e          # drives the real app on a private X11 desktop (Linux only)
npm run test:performance  # drawing speed and idle CPU, best on a quiet machine
npm run package           # installers for the system you're on
```

The end-to-end tests need `xvfb openbox picom xdotool x11-utils`. They use real pointer and keyboard
input, because that is the only way to know that clicks reach the app underneath.

## Structure

| Folder         | What it holds                                                                           |
| -------------- | --------------------------------------------------------------------------------------- |
| `src/engine`   | Shapes, hit testing, undo and drawing. Plain TypeScript with no Electron, React or DOM. |
| `src/main`     | Windows, hotkeys, tray, screenshots, settings. Owns the app's state.                    |
| `src/preload`  | The only bridge between the two sides.                                                  |
| `src/renderer` | The overlay (plain TypeScript), and the toolbar and settings windows (React).           |
| `src/shared`   | Types and constants that both sides use.                                                |

A few rules keep it that way:

- **The engine stays pure.** Its own TypeScript project has no DOM types, and lint blocks imports
  from the rest of the app.
- **Every change to a drawing is a `Command`** with `apply` and `revert`, so it can be undone.
- **Every message to the main process has a schema** in `src/main/schemas.ts`, and names the windows
  that may send it.
- **A visible overlay isn't always in use.** Ink stays on screen while clicks go through, so check
  `isCapturing`, not whether the window is visible.
- **No network requests.** An end-to-end test fails if the app makes one.

## Commits and releases

Use [Conventional Commits](https://www.conventionalcommits.org), such as `fix(overlay): …`.

To release, change `version` in `package.json`, commit, and push a matching tag such as `v0.2.0`, or
create that tag on GitHub's release page. The release workflow builds the installers and attaches them
to the release. To build installers without releasing, run the workflow by hand.
