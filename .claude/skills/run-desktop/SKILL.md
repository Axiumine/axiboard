---
name: run-desktop
description: Launch and drive the desktop app (Electron) to see a change working, click through it, read its state and take screenshots, against the dev data folder. Use when asked to run, start, try or screenshot the desktop app, or to check a desktop change in the real app rather than in the tests.
---

# Run and drive the desktop app

`drive.sh` starts `driver.mjs` in tmux: a REPL that launches the Electron app
with Playwright and takes one command per line. The app always runs against
`~/.axiboard-dev` (or `AXIBOARD_DATA_DIR`), as `npm run electron-dev`
does, never against the real data folder.

The app runs from `out/`: `launch` builds it first with
`npm run bundle` (its output goes to the log), as `npm run electron-dev`
does; `launch --no-build` reuses the last build.

Needs: `npm ci` done, `tmux`, `node`. The first `start`
installs `playwright-core` in `~/.cache/axiboard-desktop-driver`, outside
the repository (it is not a dependency of the app). On Linux without a
display it runs under `xvfb-run` (install xvfb and Chromium's libraries).

```bash
D=.claude/skills/run-desktop/drive.sh   # from the repository root
$D start                               # driver ready
$D send launch                         # the app's window, sidebar loaded
$D send dismiss                        # a fresh data folder shows "What's new"
$D send "tab memory"                   # sidebar tabs: projects, sessions, plans, memory (Files), stats
$D send "ss files-tab"                 # prints the PNG's path: read it to look
$D send 'eval __ax.dev.app.activeTab'  # any expression, await allowed, JSON back
$D stop
```

## Commands

| Command | Does |
|---|---|
| `launch [--no-build]` | build `out/` (`npm run bundle`), start the app, wait for the sidebar |
| `dismiss` | close the "What's new" dialog |
| `tab <name>` | click a sidebar tab by its `data-tab` |
| `wins` / `use <n>` | list the windows / act on window n (0 is the main one) |
| `ss [name]` | screenshot of the current window, in `$($D where)/shots` |
| `click <selector>` | click through the DOM |
| `eval <expression>` | evaluate in the current window; the renderer's modules put none of their functions or state on window (besides `api`, the preload's, and the theme objects): read state through `__ax`: the main window's `__ax.dev` has the shell's state, read-only (`__ax.dev.app.activeTab`, `.activeSessionId`…), and the actions the drivers run (`__ax.dev.loadProjects()`, `__ax.dev.openDroppedFiles(paths, target)`); the DOM is there for the rest |
| `dialogs accept\|dismiss` | answer to `alert`/`confirm`/`prompt`; each is printed |
| `wait <ms>` | pause |
| `quit` | close the app (`stop` does it too) |

A command is one line, and the driver's terminal takes at most 1023 characters of it: a longer line
wedges the driver until Ctrl-U (and a Ctrl-C then kills the driver and the app). Keep every `send`
under 1000 characters; `drive.sh send` refuses a longer one. Split a long `eval` in steps that keep
their state in the page (a variable on `document.body.dataset`, for example).

Drivers started side by side each need their own `AXIBOARD_DATA_DIR` (and `AX_DRIVER_SESSION`, and
`AX_DRIVER_OUT` for their own logs): `start` passes `AXIBOARD_DATA_DIR` into the tmux command itself, so
it is the one of the shell that starts the driver, never the one an earlier driver left in the tmux server.

The main process's output and every window's console go to
`$($D where)/app.log`: look there after something fails.

## Gotchas

- **The first steps are off.** They would cover the page of a new data folder: start the driver with `AXIBOARD_ONBOARDING=on` to see them.
- **Look at the screenshots.** A command that answers OK proves little; the PNG shows the page.
- **Dialogs are dismissed by default.** Playwright would dismiss them silently, so `confirm()` answers false. The driver prints each one; send `dialogs accept` before an action whose confirmation must pass.
- **Real data shows up.** The Files tab and the Plans tab read `~/.claude` of the machine, so screenshots can show real project names and paths. Keep them local: never commit or publish them (the repository is public).
- **A drop from outside the app cannot be synthesised fully.** A `File` made in the page has no path on disk (`window.api.getPathForFile` gives `''`). To see the sidebar's drop zone, dispatch drag events with a `DataTransfer` holding a `File`; to test what a drop does, call the function the drop calls:
  ```bash
  $D send 'eval (() => { const dt = new DataTransfer(); dt.items.add(new File(["x"], "demo.txt")); const s = document.getElementById("sidebar"), r = s.getBoundingClientRect(); for (const t of ["dragenter", "dragover"]) s.dispatchEvent(new DragEvent(t, { dataTransfer: dt, clientX: r.left + 80, clientY: r.top + 200, bubbles: true, cancelable: true })); return !document.getElementById("sidebar-drop-overlay").hidden; })()'
  $D send "eval __ax.dev.openDroppedFiles(['/tmp/demo/notes.md'], 'here')"   # or 'window'
  ```
  A real drag from Finder still needs a person (or computer use).
- **Windows opened later** (a file's window, Stats, a project tab) show up in `wins`; `use` them, and `use 0` to come back.
- **Leave the dev data as you found it.** Undo what a test added (opened files, pins, filters) before `stop`, or say what is left.
