# Axiboard Server

Axiboard in a terminal, for a Linux computer with no graphical interface: the engine of the desktop app (`src/main`) and an OpenTUI interface in **one process**, on a Node 26 of its own. The rules of the root `AGENTS.md` hold here too (branches, commits, licence headers, code caps, releases, no personal data).

```
src/electron/   the stand-in for the `electron` module: esbuild puts it in the engine's bundle in place of the real one
src/engine/     starts src/main in this process and gives the interface its Link (src/engine/start.ts → Engine)
src/link/       link.ts: the only door between the interface and the engine; computer-methods.ts: what only the computer may do
src/ui/         contract.ts (what a view is), hooks.ts (useShell, useLoaded, useEngineEvent, useKeys), the shell and the shared components
src/views/      one folder for each area; index.ts of an area exports VIEWS, views/index.ts puts them together
test/           node:test, on Node 26, with OpenTUI's test renderer
scripts/        the build and the packages
```

The build writes `dist/`, laid out as the desktop app is, so that `src/main/app-paths.ts` finds everything: `dist/out/main/` (the engine, CommonJS), `dist/out/workers/`, `dist/out/tui/index.mjs` (the interface, an ES module: OpenTUI cannot be `require`d), `dist/agent-guard.js`, `dist/templates/`.

## Rules

- A view speaks to the engine only through `useShell().link`. No file under `src/ui` or `src/views` imports from `src/main`, `electron` or `node:child_process`.
- A view uses the methods a phone uses (`shared/src/remote/contract.ts`). `link.computer()` is only for the closed list of `computer-methods.ts`. The phone's own list is never widened for the terminal.
- What the terminal version does not have: dictation, voice, the use of the screen, camera and photos, and, of the agents, trials, reviews, export and import, the questions to a model and the unattended work (`test/parity/excluded.ts`). A picture, a PDF, a PPTX or a web page shows as its name, type, size and path.
- The models of `shared/src` first. A pure model that only `companion/src` has moves to `shared/src` (one copy, with its tests), and the phone app imports it from there.
- Read with `useLoaded(key, read, events)`. Say in the view what is loading, what is empty and what failed; an error never empties what was already read.
- A view's `target` is the same object while the place is the same and says the same: the shell completes it (`ui/complete-target.ts`) and keeps it, so an effect may watch it.
- Keys go through `useKeys`, never through `useKeyboard` in a view. `ctrl+]` is the shell's prefix: no view takes it. Everything works with the keyboard alone; the mouse is a help.
- What cannot be undone asks first, with `dialogs.confirm({ danger: true })`, in the words the phone app uses.
- Colours come from the theme (`src/ui/theme.ts`, from `shared/src/app-themes`), never written in a view. A state is never told by colour alone.
- Nothing writes to stdout or stderr while the interface is up: the screen is OpenTUI's. The log is a file.
- Never `process.exit()` with the renderer alive: `renderer.destroy()` first.
- OpenTUI is pinned to an exact version. Its documentation is https://opentui.com/docs/ and `node_modules/@opentui/*/*.d.ts`; older guides that say "Bun only" are wrong for this version.
- Relative imports, `import type` for types, no enums or namespaces, as in the root. Shared modules: `@axiboard/shared/<module>`.

## Commands

```bash
npm ci          # in server/, with Node 26 (26.4 or newer)
npm run build   # writes dist/
AXIBOARD_DATA_DIR=<a folder of its own> npm start   # never the real ~/.axiboard
```

The checks run in the hooks and in CI, never by hand. Before a push that changes `server/`, `shared/` or the code of the engine (`src/main/`, `src/workers/`, `src/common/`), `scripts/check-server.ts` runs `typecheck` and `type-coverage` (100%). CI alone runs `lint` (`eslint.config.mjs`, no suppression list) and `test:coverage` (node:test on the Node of `node-version.json`, every file of `src/` and `scripts/` at 100% lines, branches and functions): `gh workflow run fast.yml --ref <branch>`. A test is `test/**/*.test.{ts,tsx,mjs}`; a view is tested with `testRender` of `@opentui/react/test-utils` (`test/ui/hooks.test.tsx` shows how).

A temporary `HOME` does not keep a trial apart: the herdr-core session is named after `AXIBOARD_DATA_DIR` alone, so without it the program joins the sessions of the desktop app of the computer.

To see it from a script, run it inside tmux on a socket of its own: `tmux -L <name> new-session -d -x 140 -y 40 '<command>'`, then `send-keys` and `capture-pane -p`.
