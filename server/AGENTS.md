# Axiboard Server

Axiboard in a terminal, for a Linux computer with no graphical interface: the engine of the desktop app (`src/main`) and an OpenTUI interface in **one process**, on a Node 26 of its own. The rules of the root `AGENTS.md` hold here too (branches, commits, licence headers, code caps, releases, no personal data).

**It mirrors the desktop app** (a decision of the owner): every feature of the window is to be in the terminal, not only what a phone has. `test/parity` measures it against every channel of `window.api` and every method of the phone.

```
src/electron/   the stand-in for the `electron` module: esbuild puts it in the engine's bundle in place of the real one
src/engine/     starts src/main in this process and gives the interface its Link (src/engine/start.ts → Engine)
src/link/       link.ts: the only door between the interface and the engine; computer-methods.ts: the channels of the computer that are open;
                window-*.ts: that door over a socket of the user alone, for a second window (--attach; engine/window-server.ts,
                and engine/window-door.ts, which lets one in only after the person's yes in the first window)
src/ui/         contract.ts (what a view is), hooks.ts (useShell, useLoaded, useEngineEvent, useKeys), the shell and the shared components
src/views/      one folder for each area; index.ts of an area exports VIEWS, views/index.ts puts them together
test/           node:test, on Node 26, with OpenTUI's test renderer
scripts/        the build and the packages
```

The one helper process a server runs is the dictation engine, for a paired phone's dictation: `src/electron/utility-process.ts` starts `src/workers/speech-engine.ts` on the carried Node, and refuses every other helper. `src/engine/screen-rows.ts` draws a session's screen from its replay, for what reads a CLI's prompt with no window.

The build writes `dist/`, laid out as the desktop app is, so that `src/main/app-paths.ts` finds everything: `dist/out/main/` (the engine, CommonJS), `dist/out/workers/`, `dist/out/tui/index.mjs` (the interface, an ES module: OpenTUI cannot be `require`d), `dist/agent-guard.js`, `dist/templates/`.

## Rules

- Typed words are never a yes, and a server opens no microphone. The voice takes what is typed in the terminal as it takes a paired device's words (`src/main/app/voice-computer.ts`): a yes to a plan and a line of a list are presses, and a question is answered on its card. What is dictated comes from a paired phone.
- A view speaks to the engine only through `useShell().link`. No file under `src/ui` or `src/views` imports from `src/main`, `electron` or `node:child_process`.
- A view uses the methods a phone uses (`shared/src/remote/contract.ts`) where there is one, and a channel of the computer (`link.computer()`) where there is none, or where a setting for the phones cuts the phone's answer. The phone's own list is never widened for the terminal.
- A feature of the desktop is left out only when a terminal does not need it (a second window) or cannot do it (a web page, the screen of the person): `test/parity/excluded.ts` says each one with why. "No screen yet" is no reason: that is in `test/parity/pending.ts`, by the phase of the plan that brings it (2 sessions on screen, 3 lists and chat, 4 agents, 5 Git, 6 GitHub and GitLab, 7 files and editor, 8 projects, Overview and knowledge, 9 work, 10 settings, 11 voice, 13 what main brought in after 2.1.8, 14 what main brought in on 2 January). A name leaves it when a file of `src/` names it, or the test fails. That list (`PENDING_BY_PHASE`) does not stop a release yet: it must be empty when phases 11, 13 and 14 are done. `PENDING` beside it, for a view being written now, still does.
- Alerts are the engine's, as in the desktop app (`src/electron/notification.ts` hands them to `ui/alerts.ts`): no view raises one. A view that shows a session says so (`views/terminal/seen.ts`), and that session is not told of while the terminal has the focus. The window's title is `ui/alerts.ts`'s alone.
- One piece for each of these, with how to use it at the top of its file: a named command and its key (`ui/commands.ts`, offered with `ui/command-registry.ts`; a session's actions are `views/sessions/session-menu.ts`), what is remembered (`ui/preferences.ts`), a text not sent yet (`ui/drafts.ts`), a diff (`ui/diff-view.tsx`), a job's log (`views/forges/log-view.tsx`), a text written for a forge (`views/forges/writer.tsx`), a picture (`ui/picture.tsx`), typing into a session (`ui/session-input.ts`: no view sends `terminal-input` of its own, but for the keys pressed in a terminal on screen and the answers to a question or a plan, `views/sessions/chat-answers.ts`; a message sent with Enter goes through `ui/prompt-waiting.ts`, which asks first when the prompt holds text that was not sent), a live terminal (`views/terminal/session-terminal.tsx`), panes (`ui/pane-board.tsx`, their saved layouts `ui/pane-layouts.ts`), a session's header (`header: SessionHeader` on the view), a line that must fit (`ui/fit-parts.ts`), what waits for the person (`ui/waiting.ts`: a part of the status line, a box over the page; `ui/guards.ts`: when a yes is not taken yet, and one press for one answer). A scrolled text that a yes depends on wraps (`Scroll wrap`). A view whose keys go to another session says so with `navigation.follow`: the target is then about that session.
- The models of `shared/src` first. A pure model that only `companion/src` has moves to `shared/src` (one copy, with its tests), and the phone app imports it from there.
- A second window is let in only by the person's yes in the first one: no setting, file, variable, method of the `Link` or tool of a session may give it, and no token of it goes to the disk. Until the yes it gets a code alone. The question comes by itself and takes no key (`ui/window-ask.tsx`), so nothing typed into a terminal answers it.
- Read with `useLoaded(key, read, events)`. Say in the view what is loading, what is empty and what failed; an error never empties what was already read.
- A view's `target` is the same object while the place is the same and says the same: the shell completes it (`ui/complete-target.ts`) and keeps it, so an effect may watch it.
- Keys go through `useKeys`, never through `useKeyboard` in a view. `ctrl+]` is the shell's prefix: no view takes it. Everything works with the keyboard alone; the mouse is a help.
- What cannot be undone asks first, with `dialogs.confirm({ danger: true })`, in the words the phone app uses.
- Colours come from the theme (`src/ui/theme.ts`, from `shared/src/app-themes`), never written in a view. A state is never told by colour alone.
- Nothing writes to stdout or stderr while the interface is up: the screen is OpenTUI's. The log is a file. The one exception is an alert (`ui/alerts.ts`): its bell and, inside tmux, its notification.
- Never `process.exit()` with the renderer alive: `renderer.destroy()` first.
- OpenTUI is pinned to an exact version. Its documentation is https://opentui.com/docs/ and `node_modules/@opentui/*/*.d.ts`; older guides that say "Bun only" are wrong for this version.
- Relative imports, `import type` for types, no enums or namespaces, as in the root. Shared modules: `@axiboard/shared/<module>`.

## Opening a channel of the computer

`link.computer()` calls the handler the window's call reaches, by the channel's name in `src/common/ipc/api-table*.ts`. The list is closed: open what a view needs, when it needs it.

1. Read the handler in `src/main`. One that asks which page calls it (`isAppPage`) refuses the terminal, and one that uses `event.sender` to reach a window has none: never give it a made-up page or window. Give the interface the service behind it instead, as `onLocalClient` hands over the launcher.
2. Add the name to `COMPUTER` in `src/link/computer-methods.ts` (an agents' one to `AGENT_COMPUTER` in `agent-methods.ts`). Its parameters and answer are typed as `window.api` is; write a type in `Here` only where the terminal takes something else.
3. A handler that asks for a file in a dialog: add it to `ASKS_FOR_A_FILE` (`src/engine/link.ts`) and give the path in `Here`. A `sendSync` channel needs nothing.
4. Call it from a view, and take the name out of `test/parity/pending.ts`.

An event that only the computer hears (an `on` member of the table that a phone does not get) reaches `link.onEvent` only when it is listed: add it to `ComputerEvent` (`src/link/link.ts`), and to `COMPUTER_EVENTS` in `src/engine/link.ts`, or to `PAGE_EVENTS` there when `main.ts` sends it to its window's page alone (`webContents.send`).

## Commands

```bash
npm ci          # in server/, with Node 26 (26.4 or newer)
npm run build   # writes dist/
AXIBOARD_DATA_DIR=<a folder of its own> npm start   # never the real ~/.axiboard
```

The checks run in the hooks and in CI, never by hand. Before a push that changes `server/`, `shared/` or the code of the engine (`src/main/`, `src/workers/`, `src/common/`), `scripts/check-server.ts` runs `typecheck` and `type-coverage` (100%). CI alone runs `lint` (`eslint.config.mjs`, no suppression list) and `test:coverage` (node:test on the Node of `node-version.json`, every file of `src/` and `scripts/` at 100% lines, branches and functions): `gh workflow run fast.yml --ref <branch>`. A test is `test/**/*.test.{ts,tsx,mjs}`; a view is tested with `testRender` of `@opentui/react/test-utils` (`test/ui/hooks.test.tsx` shows how).

A temporary `HOME` does not keep a trial apart: the herdr-core session is named after `AXIBOARD_DATA_DIR` alone, so without it the program joins the sessions of the desktop app of the computer.

To see it from a script, run it inside tmux on a socket of its own: `tmux -L <name> new-session -d -x 140 -y 40 '<command>'`, then `send-keys` and `capture-pane -p`.
