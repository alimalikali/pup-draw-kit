# Pup Draw Kit

Draw over anything on your screen. When you share your full screen in a meeting, the others see
your drawings live.

![Drawing over a terminal with the toolbar at the bottom](docs/screenshot.png)

- **Draw:** pen, highlighter, eraser and text, with colour, width and opacity
- **Diagram:** boxes with labels inside, and connectors that stay attached when you move a shape. Copy
  the result as [Mermaid](https://mermaid.js.org) and paste it into a README or pull request.
- **Tidy:** hold still at the end of a rough stroke, and it becomes a clean line, box, diamond or
  ellipse
- **Present:** laser pointer, fading ink, whiteboard and blackboard
- **Capture:** copy and save a region or the full screen, with your drawings in it
- **Private:** no account, no telemetry and no network requests. Only your settings and screenshots
  are written to disk.

> This is an early version. Linux is tested most. The Windows and macOS builds come from the same
> code but have had little testing on real machines.

## Install

Download the file for your system from the
[releases page](https://github.com/alimalikali/pup-draw-kit/releases).

| System               | File        | Notes                                                                                                     |
| -------------------- | ----------- | --------------------------------------------------------------------------------------------------------- |
| Debian, Ubuntu, Mint | `.deb`      | Recommended on Linux. Install with `sudo apt install ./pup-draw-kit-*.deb`.                               |
| Other Linux          | `.AppImage` | Make it executable, then run it. Some systems block its sandbox. See [Troubleshooting](#troubleshooting). |
| Windows 10 or later  | `.exe`      | The app isn't signed, so Windows shows a warning first.                                                   |
| macOS                | `.dmg`      | The app isn't signed by Apple. Allow it under System Settings, Privacy & Security.                        |

## Use

| Keys                     | Action                                   |
| ------------------------ | ---------------------------------------- |
| `Ctrl+Alt+A`             | Start or stop drawing                    |
| `Ctrl+Alt+X`             | Clear all                                |
| `Ctrl+Alt+S`             | Screenshot a region, or Enter for it all |
| `Esc`                    | Stop drawing and click through again     |
| `1` to `8`               | Pick a colour                            |
| `W`                      | Show or hide the whiteboard              |
| `Enter`                  | Label the box you just drew or selected  |
| `Ctrl+Z`, `Ctrl+Shift+Z` | Undo, redo                               |
| `Shift` while drawing    | Straight lines, squares and circles      |
| `Delete`, arrow keys     | Remove or nudge the selection            |

The first three work everywhere and can be changed in Settings. The others work while you draw. Each
tool also has a letter, shown when you point at it in the toolbar.

Share your **full screen**, not a window or tab. The drawings are in a window of their own, so
single-window sharing leaves them out.

### Draw a diagram quickly

1. Draw a box, press `Enter`, type its label and press `Enter` again.
2. Pick the connector and drag from the box to an empty spot. The next box appears there, already
   joined, and waits for its label. Hold `Shift` for a loose end instead.
3. Choose **Copy diagram as Mermaid** in the toolbar's menu.

### Commands

A running app also obeys these, so you can bind them to keys in your desktop's settings:

```sh
pup-draw-kit --toggle-draw
pup-draw-kit --clear
pup-draw-kit --undo            # and --redo
pup-draw-kit --screenshot      # and --screenshot-full
pup-draw-kit --settings
pup-draw-kit --quit
```

## Wayland

Native Wayland windows can't keep themselves on top or choose their position, so on Wayland the app
runs through XWayland. Two things can differ from X11:

- **Hotkeys** may not work while a native Wayland app has focus. Bind the commands above in your
  desktop's keyboard settings instead.
- **Screenshots** may open your desktop's own screen picker first.

## Troubleshooting

- **The AppImage doesn't start on Ubuntu 24.04 or later.** Ubuntu blocks the sandbox of apps that
  have no AppArmor profile. Use the `.deb`, which installs one.
- **The background is black instead of transparent.** Your desktop needs compositing. Turn it on in
  your window manager's settings, or run a compositor such as picom.
- **A hotkey also triggers something else on Linux Mint.** The app can't detect a clash with
  Cinnamon's own shortcuts, so no warning appears. The default hotkeys don't clash. If yours does,
  pick another one in Settings.
- **There is no tray icon on GNOME.** GNOME needs the AppIndicator extension for tray icons.
  Everything in the tray menu is also in the toolbar.

## Develop

You need Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the tests and the structure of the code.

## Licence

[MIT](LICENSE)
