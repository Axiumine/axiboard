# Renderer (TypeScript and React)

The desktop app's windows: their pages, their React views and the imperative hosts they wrap (xterm, CodeMirror, `<webview>`, iframes). How it is built, where each area lives, the rules, and the tests.

## Pages and build

- **Pages.** Each window is `src/renderer/<page>.html`: `index.html` (the main window, also a project's or a session's window), `annotations.html`, `commands.html`, `file-window.html`, `listening.html`, `pptx-preview.html`, `project-icon.html`, `notifications.html`, `prompt-improver.html`, `screen-control.html`, `stats.html`, `task-manager.html`, `voice.html`, `web-window.html`.
- **Build.** Vite (`vite.config.mts`, run by `scripts/build-renderer.mjs` in `npm run bundle`) builds every page into `out/renderer/<page>.html`. Main opens them with `loadFile` through `src/main/app-paths.ts` (one file:// origin, so they share localStorage). The build holds one copy of every module (one React, one `@codemirror/state`; `scripts/editor-chunks.mjs` fails the build otherwise).
- **What a page loads.** Its stylesheets, the blocking head script `theme-boot.js` (built from `theme/boot.ts`: theme, accent and fonts set before the first paint), and one module script, its islands entry. Two pages are built apart: `pptx-preview.html` loads `pptx-preview-bundle.js` (an esbuild IIFE of `pptx-preview/pptx-preview.ts`, `npm run bundle:pptx`), and `project-icon.html` loads `project-icon.js` (from `src/common/project-icon.ts`, types stripped).
- **Static files.** `legacy/` holds only CSS and images. The build copies them beside the pages under their own names; `material-icon-theme` and `@fontsource*` are linked from `node_modules` at run time.
- **Shared modules.** Pages import `shared` directly, by relative path. `testing/build-classic.mjs` makes classic copies of them in `testing/classic/` (not committed): only tests use them.
- `npm run dev:renderer` serves the pages with hot reload, without `window.api`: never use it to verify a change; run the app (`npm run electron-dev`, or the run-desktop skill).

## Islands entries

`islands/<page>.tsx` is the one module script of `<page>.html`. It runs once the page is parsed, before `DOMContentLoaded`.

- `islands/index.tsx` installs `window.__ax`, renders the page's containers (`app/shell/Containers.tsx`), then the app shell, then every area of the main window in a fixed order (the sidebar's bridge last), then the page's vendors (`installPageVendors`, `app/install-page-vendors.ts`) and the dev hooks (`installDevBridge`, `app/dev-bridge.ts`). The shell's boot is the page's first `DOMContentLoaded` listener (`bootAppShell`, registered by `installAppShell`).
- The tool windows' entries (`commands.tsx`, `file-window.tsx`, `prompt-improver.tsx`, `stats.tsx`, `task-manager.tsx`, `notifications.tsx`, `voice.tsx`, `web-window.tsx`) and those of the two signs that stay on the screen (`listening.tsx`, `screen-control.tsx`) install the bridge and their one view; `annotations.tsx` installs its view alone; `file-window.tsx` also installs the viewer, the terminal zoom and its vendors (`installPageVendors`).
- The install order matters (an area binds its listeners and wraps where its install runs): add a new install after what it depends on.

## Folders

| Folder | What it holds |
|---|---|
| `app/` | `mount.tsx` (`mountIsland`, `unmountIsland`, `isMounted`), `page-vendors.ts` / `install-page-vendors.ts` (the editor, marked and DOMPurify a page has), `dev-bridge.ts` (`window.__ax.dev`) |
| `app/shell/` | The main window's state (`state.ts`), session events (`ipc.ts`), session lifecycle (`open-session.ts`, `running.ts`), tabs and global shortcuts (`tabs.ts`), boot (`init.ts`, `install.ts`), status bar (`StatusBar.tsx`), page containers (`Containers.tsx`), polling (`scheduler.ts`) |
| `app/nav/` | The screen history and the mouse's back button (not in a project's or session's window) |
| `app/wire/` | What fills the seams of the main window: one file per area, all run by `wirePage()` (see Rules) |
| `app/keymap/` | The KeymapService |
| `islands/` | One entry per page |
| `ui/` | The primitives every view uses (below) |
| `state/` | Observable stores, their hooks, `useIpcEvent`, `window.__ax` |
| `terminal/` | xterm: manager, WebGL budget, zoom, themes, `TerminalRegistry`, `<TerminalSlot>` |
| `editor/` | The one editor (CodeMirror) and its React wrappers |
| `theme/` | The head script, theme hooks, inline painting, the palette manifest |
| `views/<area>/` | One folder per area (below) |
| `pptx-preview/` | The PowerPoint preview page's script |
| `legacy/` | CSS and images only, copied beside the built pages |

## Rules

- **Every view is a live React root.** Mount it with `mountIsland(container, element, { sync })` (one root per container, under `StrictMode`). Pass `sync: true` when the caller reads the DOM right after the call. Draw again by rendering the same root: keyed children keep their elements, so focus, scroll, open drawers and typed text survive.
- **No HTML by hand.** Never `renderToStaticMarkup` into `innerHTML`, never DOM built by hand. Markup that arrives as a string (GitHub's HTML, an SVG icon) goes in through one `dangerouslySetInnerHTML` or `<Icon svg>`.
- **Imperative code only to host** xterm, CodeMirror, `<webview>` and iframes, in an empty slot React renders and never moves. Wrap them; never re-create one. Terminals go through `<TerminalSlot>` (below).
- **IPC events** (`window.api.onX`) through `useIpcEvent(window.api.onX, handler)`: it subscribes on mount, unsubscribes on unmount, and always calls the latest handler.
- **Shortcuts** through the KeymapService, never a raw `keydown` listener on window or document (dialogs' own Escape excepted, see Keyboard).
- **Overlays** (menus, popovers, dialogs, `confirm`/`alert`) through the overlay target helpers (see Overlays).
- **Same CSS class names and ids** as the stylesheets in `legacy/` expect; colours from the palette's CSS variables (`legacy/palette.css`).
- **Imports go one way.** No two modules import each other, however long the way round (dependency-cruiser, no baseline; `import type` does not count). Nothing else is layered: a folder may import any other, as long as no cycle closes. A module that must call one that imports it, directly or through others, declares what it calls, a **seam** (`seam<T>('what')` of `state/seam.ts`, or a `set…` function of its own, typed with `import type`), and `app/wire/` fills it (`wirePage()`, which `islands/index.tsx` runs before any install): used before that, it throws. In the app only `islands/index.tsx` imports `app/wire/`; a test that runs a real module through a seam calls the wire function of its area.
- **Imports, not globals.** Modules import what they use; no module under `src/renderer` publishes a function or a value on `window` by name or reads one by name (`test/renderer-no-page-globals.test.js` keeps it so). What is on `window`: the preload's `window.api`, `window.__ax`, what the head script theme-boot.js sets (`AppTheme`, `AppThemes`, `AccentColor`, `AppFont`, read through `theme/react.tsx` and `theme/paint.ts`), and `sidebarBridge` in the main window (`views/sidebar/two-windows.ts`). xterm and the JSONC parser are imported as packages; the editor, marked and DOMPurify are looked up at call time through `app/page-vendors.ts` (`pageEditor()`, `pageMarked()`, `pageDomPurify()`), which the entry fills once.

## State

- **`app/shell/state.ts`** holds the main window's state: `app` (its values, each an `ObservableValue`; React reads one with `useValue(appValue(name))`), `openSessions` and the other Maps and Sets, `el(name)` for the page's elements (looked up at each read), `projectWindow()` and `sessionWindow()` for the window's mode.
- **`state/observable.ts`**: `ObservableMap` (a real Map that notifies), `ObservableValue`, `Signals`. **`state/useStore.ts`**: `useObservable`, `useValue` (`useSyncExternalStore`).
- **`window.__ax`** (`state/bridge.ts`, `installBridge()`): the store bridge (`state.sessionMap`, `state.values`, `state.signals`), and in the main window `dev` (`app/dev-bridge.ts`: the shell's state read-only as `__ax.dev.app`, `loadProjects()`, `openDroppedFiles()`). A dev and E2E bridge only (tests and the run-desktop skill's `eval` read state through it), never a channel between modules.
- **Functions other windows wrap** are chains their owner keeps (`app/shell/replaceable.ts`): `showSession` (`wrapShowSession` in `terminal/terminal-manager.ts`), `launchNewSession` and `openSession` (`wrapLaunchNewSession`, `wrapOpenSession` in `app/shell/open-session.ts`), `openRawTerminalSession` (`wrapOpenRawTerminalSession` in `views/dialogs/session-launch.ts`), `selectSession` (`wrapSelectSession` in `views/stopped-session/stopped-session.ts`), `navigateSession` (`wrapNavigateSession` in `views/grid/grid-view.ts`). The Overview, the session window and the project window wrap them at install; every caller goes through the chain.
- **Polling** (`app/shell/scheduler.ts`): `every(name, ms, fn)`, `rearm(name, ms, fn)`, `pollChain()`. The timers: `active-sessions` (3 s while a terminal runs, else 30 s), `time-ago` (30 s), `resources` (15 s), `quota` (5 min).
- **index.html only.** The viewer reaches what only index.html has through `views/viewer/page-hooks.ts` (the file window loads the viewer alone).

## Keyboard

**Which keys.** The shortcuts of Settings › Shortcuts are commands (`src/common/shortcuts/commands.ts`) with keys the user can change: a listener asks `app/shortcuts/bindings.ts` whether a press is its command (`isShortcut(id, event)`, `sessionStep(event)`), and a button shows them with `followKeys(id, show)`. `app/shortcuts/run.ts` says what each command does, `install.ts` listens to them. A new command goes in `commands.ts` and in `run.ts` (a test says when one is missing). The new untitled file's is heard by the main process (`src/main/app/untitled-window.ts`), in every page. Where the user is, for New and the + menu: `app/nav/current-place.ts`.

**Without keys.** The main process can ask a window for a command, or for a place the palette goes to (`src/main/app/app-commands.ts`): only what `src/common/shortcuts/app-commands.ts` lists, where a new command of `commands.ts` must be put, as allowed or as left out with its reason: what starts, resumes or makes something is left out. `app/shortcuts/asked-commands.ts` does it and answers whether there was something to do it on: a command of `run.ts` returns `false` when there was not. It looks first (`isThere`, `leavesUnsaved`): a command that would start a stopped session again, show something else than it names, or ask the user before it acts answers `false` at once, and nothing happens afterwards. Done in the detached sidebar it answers `'in-sidebar'`, and the main window stays behind.

`app/keymap/keymap.ts`: `registerKeys({ id, target: 'window' | 'document', phase: 'capture' | 'bubble', windows: 'both' | 'this', priority?, handler })` returns its removal. Each group (type, target, phase, windows) is one native listener, added with its first binding. Bindings run by priority, then registration order; a handler returning true stops its group. `useKeyBinding(binding)` (`app/keymap/react.ts`) for a component; `keymapBindings()` lists them.

| id | Listens on | Windows | Registered by | Keys |
|---|---|---|---|---|
| `session-shortcuts` | document, bubble | both | `app/shell/tabs.ts` at boot | ⇧⌘G (Session Overview), ⇧⌘[ ], ⌘Arrows (session navigation; arrows left to text fields; skipped when xterm set `_handled`) |
| `app-shortcuts` | document, bubble | both | `app/shortcuts/install.ts` at boot, after the shell | the commands of Settings › Shortcuts that no other binding has: ⌘N, ⇧⌘J, ⇧⌘P (the command palette, `views/project-files/quick-open.tsx`), and those the user sets |
| `command-palette` | document, bubble | this | `views/commands/CommandPalette.tsx` | ⇧⌘K |
| `viewer-find` | document, bubble | this | `views/viewer/viewer-panels.ts` | the shown viewer's find keys |
| `save-page-off` | document, bubble | this | `views/viewer/viewer-toolbar.tsx` | ⌘S (blocks Chromium's Save Page) |
| `prompt-improver` | document, bubble | this | `views/prompt-improver/PromptImproverMain.tsx` | the improver's keys |
| `files-search` | document, capture | this | `views/project-files/search-island.ts` | the Files tab's search |
| `files-quick-open` | document, capture | this | `views/project-files/search-island.ts` | ⌘P (Ctrl+P): Go to File, over the Files tab |
| `files-switcher`, `files-switcher-pick` (keyup) | document, capture | this | `views/project-files/search-island.ts` | Ctrl+Tab: the Switcher over the files open in the Files tab; Ctrl let go opens the one chosen |
| `transcript-find` | document, capture | this | `views/transcript/install.ts` | ⌘F in the message viewer |
| `chat-find` | document, capture | this | `views/chat/ChatView.tsx` | ⌘F in the Chat (from its composer too) |
| `shortcut-recorder` | window, capture | both | `views/settings/ShortcutRow.tsx`, while it records | every key |
| `untitled-save` | document, bubble | this | `views/viewer/untitled-window.tsx` | ⌘S outside the editor |
| `overview-edit` | document, bubble | this | `views/overview/edit/use-edit-keys.ts`, while an Overview is being edited | arrows (move the widget with the focus), ⇧Arrows (resize it), Delete, ⌘Z and ⇧⌘Z (Ctrl+Y too), Escape (Cancel, or puts back what is dragged) |
| `tile-view` | window, capture | this | `views/tiles/tile-view.ts` | ⌘⌥Arrows (pane focus) |

⌘ is Ctrl outside macOS. "this" bindings are not heard in the detached sidebar's window.

**Escape.** Every dialog and menu listens for Escape itself (the `ui/` primitives and the views' dialogs), so every open dialog hears it: two open dialogs both close. That is the intended behaviour. The KeymapService's `pushEscapeLayer` (only the top layer hears Escape) exists but is not used: do not adopt it for one dialog alone. Views that listen only while shown (`views/overview/overview.ts`, `views/overview/dock.ts`, `views/sessions-tab/view-popover.ts`, `views/git-graph/keyboard.ts`) add and remove their listeners with the view.

## Overlays and the detached sidebar

The sidebar can live in a window of its own while every module runs in the main page (`views/sidebar/two-windows.ts`, `views/sidebar/undock.tsx`, `views/sidebar/sidebar-page.ts`). Where an overlay opens depends on the window the user last pressed in:

- menus and popovers (`.ctx-menu`, `*-popover`) open in that window;
- `*-overlay` dialogs open in the main window, which comes forward (`api.revealMainFromSidebar(true)`);
- native `confirm`/`alert` are asked over that window (`confirmOnTarget`, `alertOnTarget`).

Use `ui/overlay-target.ts` for all of them: `<OverlayPortal kind="menu" | "dialog">` or `useOverlayTarget(kind)` in React, `placeOverlay(node, kind)` outside React, `overlayTarget(kind)` to ask where. These mark the node `data-react-owned` (`REACT_OWNED`): without the mark the node can be moved under React and its unmount throws `NotFoundError`. A node that is not an overlay (an island's host, a classless dialog container) goes to `appendToPageBody(node)` / `pageBody()`: it stays in the main page and brings nothing forward.

- Sidebar elements are looked up with `byIdInPage`, `queryInPage`, `queryAllInPage`, `containsInPage`, `activeElementInPage()` (`views/sidebar/page-lookups.ts`), or `useOwnerDocument()` in React (`views/sidebar/owner-document.tsx`). Listeners that must hear both windows use `listenOnBothWindows` or `useGlobalEvent`.
- Openers (`openSession`, `selectProject`, `openPlan`, `openFileHere` …, the list in `views/sidebar/reveal.ts`) bring the main window forward after a press in the sidebar's window: call them through `withReveal(name, fn)` when the call starts from the sidebar.
- `test/sidebar-two-windows-users.test.js` keeps `testing/two-windows-users.json` empty: no code may patch the page's lookups, listeners or `document.body` for the sidebar.

## Terminals

Terminals are made by `terminal/terminal-manager.ts` (`createTerminalEntry`) and live in `#terminals`; their I/O stays imperative. To show one in a React tree:

- **`<TerminalSlot id className hidden fit claim>`** (`terminal/TerminalSlot.tsx`). On mount it moves the session's existing `.terminal-container` into its div and refits it; on unmount it gives it back to `#terminals`, unless another slot took it. While the session lives, hide the slot (`hidden`) rather than unmount it. Create the terminal first: a slot mounted before holds nothing until rendered again. `claim={n}` takes the terminal each time `n` goes up; `fit={false}` leaves fitting to the view.
- **`terminalRegistry`** (`terminal/registry.ts`), for code outside React: `adopt(id, host, { before, fit })` returns an ownership token; the latest adopt owns the terminal, so a `release(token)` from an earlier owner does nothing and mount/unmount order does not matter. Also `restore`, `giveBack`, `owner`, `ownerOf`, `isOwner`, `refit`. Ownership follows the element, so it survives a session re-key (Codex, a fork). The WebGL budget needs nothing from a slot.
- Where they are placed: a tile pane's body is a `<TerminalSlot claim fit={false}>` (`views/tiles/TilePane.tsx`); a grid card and an Overview card adopt the terminal before their footer; the task runner's log has its own xterm, made once and never moved.

## Editor

- `editor/core.ts` makes the editor; `editor/addons/` are chunks loaded with `import()` when first needed (Vim, the language-server client, more languages).
- **`<CodeEditor>`** (`editor/CodeEditor.tsx`) and **`<MergeView>`** (`editor/MergeView.tsx`, unified or split). The editor is made once when the component mounts and destroyed when it unmounts, never re-created by a render: to show another file, give another `key`. A later `doc` is applied in place (cursor, scroll and undo stay). `onChange`, `onSave` (Cmd/Ctrl+S), `onReady(view)`; the `ref` is an `EditorHandle` (`view`, `text()`, `setText()`, `focus()`).
- **View code imports only types from the editor's modules.** It reaches the editor through `editor/factories.ts`, `<CodeEditor>`, `<MergeView>` and `pageEditor()`; `test/editor-factories.test.js` checks that these carry no `@codemirror` package of their own.

## Theme

- `theme/boot.ts` (theme-boot.js) sets theme, accent and fonts before the first paint and syncs windows through storage events. React reads them through `theme/react.tsx`: `useAppTheme()`, `useAccent()`, `useFont(setting)`, `useFonts()`, `ThemeProvider` / `useTheme()`. They follow `app-theme-changed`, `accent-color-changed` and `app-font-changed`.
- **Inline colours.** A colour a view sets on one element (stars, project marks, repository colours, PR labels, the Git graph's SVG …) is painted for the current theme: `usePaint()`, or `usePainter()` (`color`, `style(styleObject)`, `markup(html)`); `<Painted>` for markup handed over as a string; `currentPainter()` outside a render (`theme/paint.ts`). Checked by `theme/inline-paint.equiv.test.tsx` over every theme.
- `scripts/css-vars/convert.mjs` turns the sheets' literal colours into variables and writes `legacy/palette.css` and `theme/palette.generated.json`: run it after adding a literal colour.

## UI primitives (`ui/`)

| Need | React | Outside React |
|---|---|---|
| A menu (right-click, "…") | `<ContextMenu items position onClose>` | `showContextMenu(items, { x, y } \| { anchor })`, `closeContextMenu()` (`ui/context-menu.ts`) |
| A one-field prompt | `<PromptDialog … onResult>` | `showPromptDialog(options)` → `Promise<string \| null>` |
| A form dialog (busy, error, Enter and Escape) | `<FormDialog title onSubmit onCancel>` | `openFormDialog(options)` |
| "Are you sure?" | `<ConfirmDestructive message onResult>` | `confirmDestructive(message)` |
| A popover under an anchor | `<Popover anchor className onClose closeOnEscape>` | |
| A tooltip | `<Tooltip at={{ pointer }} \| {{ anchor }}>` | |
| A tab bar that scrolls sideways | `<ScrollingTabs activeSelector scrollLeft revealKey>` | `bindScrollingTabs`, `addScrollArrows` |
| A resize handle | `<Splitter min edge startSize onResize onResizeEnd>` | `dragSize` |
| Repository tabs | `<RepoTabs>` (`ui/RepoTabs.tsx`) | |
| Icons | `<Icon svg>` / `<Icon name size>`, `ICONS`, `PICONS` (`ui/icons.ts`) | |
| A tool window's pin | `<WindowPin>` | |

Menu items (`ui/menu-model.ts`): `{ label, icon, hint, danger, disabled, muted, onClick, submenu, side }`, `{ sep: true }`, `{ head }`; falsy entries are skipped. These components route themselves through the overlay target.

## Views

| Folder | Area |
|---|---|
| `views/projects/` | The sidebar's project list: rows, drag order, session drawers, menus, `selectProject` (one live tree in `#projects-content`). The sessions split in one page are a group of a drawer, read from the saved layouts at each render (`split-groups.ts`) |
| `views/project-page/` | A project's page: routing of the main area, header, track cards, Plan and Todos, Settings tab, project window mode |
| `views/project-flows/`, `views/new-project/` | Track and project flows (rename, attach, snooze, remove …) and their dialogs; New project |
| `views/sidebar/` | The sidebar in two windows, the Sessions tab's list (`sessions/`), the drop zone, tab tooltips |
| `views/overview/` | The Session Overview: cards, panel, dock, closed cards, groups, hand tool. Also the widgets of [a project's Overview](#a-projects-overview): the grid (`OverviewGrid.tsx`), the card, `bodies/`, `own/`, and `edit/`, which composes it |
| `views/sessions-tab/` | A project's Sessions tab (Chat, Terminal or Cards, the bar, drag into the split). The mode is per project and only in memory (`sessionsTabMode`, default Terminal): Chat shows `views/chat/` (hosted by `chat-host.tsx` in `#chat-view`) for the session in focus and hides `#terminals` and `#grid-viewer` (the file panel stays beside it) with the `sessions-chat` class on `#terminal-area`; the terminals stay alive and Terminal refits them through `showSession`. A plain terminal session has no chat: with one in focus the terminal shows and the Chat button is disabled |
| `views/tiles/`, `views/grid/`, `views/split/` | Split panes (a binary layout tree, `tile-layout-model.ts`), the session grid, starting a session beside another |
| `views/session-window/` | A session in a window of its own, and the main window's side of it |
| `views/stopped-session/`, `views/transcript/` | A stopped session's panel; the message viewer |
| `views/task-runner/` | A project's tasks: buttons, popover, log view |
| `views/dialogs/`, `views/session-config-form/` | New session (dialog and popover), resume, add project, launch helpers |
| `views/viewer/` | The file viewers (`ViewerPanel`, toolbar, `EditorTabs`, JSON reader, file actions) and the file window |
| `views/files/`, `views/files-common/` | The sidebar's Files tab (its sections are `shared/src/files-sections.ts`, which the phone uses too; a file opened from the system makes main send `opened-files-changed`, and `app/shell/init.ts` reloads the tab when it is shown), the note panel, the session file panel |
| `views/project-files/` | A project's Files tab and its search |
| `views/plans/` | The Plans tab |
| `views/agent-profiles/` | The Agents tab: its two lists (`AgentList.tsx`; the ready agents are in `CatalogList.tsx` and `CatalogPage.tsx`, and which list and area is open in `catalog-state.ts`), an agent's page and its tabs (`AgentPage.tsx`; a tab is added with `registerAgentTab`, a button of the header with `registerAgentAction`, both wired in `install.tsx`), Ask an agent, the questions to a model (`Learn*`), trials, reviews, export and import, and the agent's mark on a session's rows. The engine is in `src/main/agents` |
| `views/checks/` | What to look at in a session's branch, the check that a test failed before, Who changed it and the warning of two sessions on one file (`src/main/checks`) |
| `views/unattended/` | The work that runs while you are away: the night queue and the waiting sessions, Hand over tonight, Send back, Continue at, and their Settings and cards |
| `views/git-workspace/`, `views/git-changes/`, `views/git-graph/`, `views/pull-requests/`, `views/issues/`, `views/actions/`, `views/gitlab/`, `views/worktrees/` | The Git tab: the shell (the row of repositories each view gives it through `git-workspace/WorkspaceRepoTabs.tsx`, and the bar of the views the shown one has, `git-workspace/bar-state.ts`), the Changes and commit (the History's Uncommitted Changes panel and the Changes window), Git Graph, Worktrees, GitHub's Pull Requests, Issues and Actions, GitLab's Merge Requests, Issues and Pipelines |
| `views/knowledge/` | The Knowledge tab (the code graph) |
| `views/factory/` | The Factory tab: the run bar with its four levels of autonomy, the Needs you inbox, the board and the Gantt view, the job drawer (files, runs, live log), the queue picker, the settings with the providers (Codex, OpenCode, the OpenRouter key and model picker), Ask the factory and the consent dialogs of the software factory (`renderFactoryTab` in `factory-island.tsx`; `FactoryTabLabel` is its label in the tab bar; its sheet is `legacy/factory.css`). The engine is in `src/main/factory`; see `docs/software-factory.md` |
| `views/merge-queue/` | The Queue tab (the merge queue): the screen that turns it on, the commits being checked, waiting, landed and rejected with their failure cards, and the program's own dashboard in a read-only terminal that lives through the page's redraws |
| `views/activity/` | The Activity tab (what the agents did: totals, signals, reviews, tokens and cost, tools, commands, sessions with their timeline, search), its switches in the project's Settings, and the dialog that downloads the history. The words and the numbers are written by `shared/src/activity-text.ts`; what reads the transcripts and answers is in `src/main/activity` |
| `views/project-env/` | The Preload tab, language servers, repository web links |
| `views/schedules/` | Scheduled tasks and the New squad dialog |
| `views/settings/`, `views/remote-access/`, `views/donate/`, `views/star/` | Settings and Licenses, phone access, the Settings' donation box, the box under the projects list that asks for a star |
| `views/onboarding/` | The first steps (`open.tsx`; `src/main/onboarding.ts` says to whom): the window with their list (`Onboarding.tsx`) and a file for each. Each shows a part that is elsewhere too, and shares its code: the check of the installation and the settings (`views/settings/`), the pairing (`views/remote-access/`), New project |
| `views/notifications/` | The notification center: the bell of the sidebar's strip (`install.tsx`), its bubble (`NotificationsBubble.tsx`), the window of its own (`notifications.html`) and what both show (`NotificationCenter.tsx`, over `store.ts`); Send (`SendDialog.tsx`, `send-files.ts`) and what another device sent (`SentDialog.tsx`), drawn beside the bubble by `NotificationDialogs.tsx`; its rules are shared with the phone (`shared/src/notifications-model.ts`, `send-model.ts`) |
| `views/confirmations/` | The questions of sessions that wait for a yes or no (`src/main/manage/confirmations.ts`), in a corner of the main, project and session windows |
| `views/voice/` | The voice's window (`voice.html`, `island.tsx`; `src/main/voice/window.ts`): the field to type in and its microphone, what was said last with what came of it (`TurnView.tsx`), the questions of the voice, what it did with Undo, and in `board/` the plan of a task, every step and button drawn by the app from the main process's typed plan (`Board.tsx`), with the model's free explanation in a part where nothing acts (`Explained.tsx`). A list, a question or a plan is answered by voice only while the page tells the main process that all of it is in sight |
| `views/listening/` | The computer's microphone: `listening.html` has it (`capture.ts`, `samples.ts`) and is the sign that it is open (`Indicator.tsx`; `src/main/listening/window.ts`). Dictation in the other pages: the microphone on the field the user is in (`FloatingDictate.tsx`, `focused-field.ts`, `floating-place.ts`) and of a session's Chat and terminal (`DictateButton.tsx`), which open a dictation that goes on until it is stopped (`until-stop.ts`) with its bar (`DictationBar.tsx`, `bar-drag.ts`); the keys that are held (`dictate.ts`); where the words go (`dictation-target.ts`, `write-in-field.ts`) and those that found no place (`DictationNotice.tsx`). `install-floating.tsx` puts it in a page |
| `views/screen/` | What a session draws on the screen (`annotations.html`; `src/main/screen/drawings.ts`): a page that only draws, from its own address, with a look nobody can change |
| `views/screen-control/` | The frame that is on the screen while Axiboard has the mouse and the keyboard (`screen-control.html`; `src/main/screen-control/frame-window.ts`): Pause, Resume and Stop, each always in its place, and the act that waits for a click |
| `views/commands/`, `views/prompt-improver/`, `views/stats/`, `views/task-manager/`, `views/web/` | The tool windows and their in-page versions |

Patterns in these views:

- **Controllers and repaints.** Large views keep their state in a controller and render one root; a "repaint" bumps a counter and renders at once (`flushSync`) over the same nodes. Only what must start afresh is keyed by that counter. The Git graph's `gitGraphDraw(container, node, { keep: true })` (`views/git-graph/root.tsx`) keys rows by commit, files by path, branches by name.
- **Native events kept on purpose.** Where the old behaviour depended on the native `change` (fires on blur or Enter; React's `onChange` fires on input) or `search` events, a component listens through a ref (the Actions "Run workflow" ref box, the Git graph's settings fields).
- **Environments.** Areas that read much of the page take it through an environment a test can replace (`views/projects/list-env.ts`: `setListEnv`, `setStandIns`; `views/project-flows/flows-env.ts`; `views/sidebar/sessions/env.ts`).

## A project's Overview

It is made of widgets, and the same ones show in the companion apps.

- **Sources** (`src/main/overview`): what widgets read. The hub (`hub.ts`) reads each one once and shares the answer with every window and phone. `shared/src/overview/sources.ts` says what kind each is and how often it is read.
- **Widgets** (`shared/src/overview`): the catalogue, the grid's rules and, for each widget, a pure function from the answers of its sources to a description (rows, figures, bars, a strip, text). No Node, no DOM.
- **Shapes**: each app draws those descriptions (`views/overview/bodies` here, `companion/src/components/overview/bodies` there). A widget that no shape fits has a component of its own in `own/`, in both.
- **Actions** are data (`{ op: 'open-session', id }`), carried out by each app.
- **Editing** (`views/overview/edit` here): the steps, undo, the save and the words are in `shared/src/overview/edit*.ts`, with no Node and no DOM. `open-edits.ts` keeps the edits outside React, so that none is lost with the page. Whatever takes the user away from the Overview goes through `leave.ts`, which asks before something unsaved is left.

To add a widget:

1. **Catalogue**: its id, tab, title, text and size in `catalog.ts`.
2. **Source**, if it needs a new one: its type in `sources-<group>.ts`, and its entry in `SourceData`, `SOURCE_LABELS` and `SOURCE_KINDS` (`sources.ts`). One that no event tells of also needs a pace in `SOURCE_PACES`. Write its reader in `src/main/overview/readers/` and add it in `src/main/app/overview-*wiring.ts`; a reader of several repositories goes through `repo-parts.ts`. A phone that has the agents' words off must not get them (`WITHOUT_WORDS` in `src/main/remote-overview.ts`).
3. **View**, in `widgets/<group>.ts`: `{ ...CATALOG.x, sources, shape, view }`, where `view` goes through `fromSources`, which makes the loading and error states. Add `opens` when "Open" is more than the tab.
4. **Registry**: its name in `WIDGETS` (`registry.ts`).
5. **Rows**: only `state` is always in sight; `detail` and `meta` are hidden in a narrow card. A `tone` comes with a `state` or an icon that says the same.
6. **A shape of its own**: `shape: 'own'`, `body: { kind: 'own' }`, and a component in `own/index.ts` of each app. It asks for no source by itself.
7. **A new action**: in `action-openers.ts` if it opens something, in `actions.ts` if it changes something, in both apps. Throw what the user must read, or `Gone` when the thing is no longer there.
8. **Desktop**: after a change to `overview.css` run `node scripts/css-vars/convert.mjs`, and do not import `views/project-page/` from the grid, a card or a body (it closes an import cycle).
9. **Companion**: a new icon name goes in `src/overview/icons.ts`; text in a card is `CardText` (`Whole` if it may be cut); what is pressed is `ActionButton` or `ActionArea`, at least 48 high; sizes come from `useCardScale()`. No `toSorted`, `toReversed` or `toSpliced` in `shared/` and `companion/`.

## Tests

- **Components:** Vitest, jsdom and React Testing Library, `*.test.tsx` next to the sources (`vitest.config.mts`; `test-setup.ts` adds jest-dom). `npx vitest run src/renderer/views/<area>` runs one area.
- **Node tests:** node:test with tsx in `test/`, run by `testing/run-node-tests.mjs` (`node testing/run-node-tests.mjs test/a.test.js` for one file). Some load renderer modules as a classic script in a vm context or a jsdom page, through the builders in `testing/` (`*-classic.js`, `islands-build.js`). `testing/paths.js` gives a module's current path from its old name.
- **Goldens.** The golden harness is `testing/golden/` (read its `README.md`): `loadLegacy`, `renderReact`, `normalizeHtml`, `expectGolden` (writes when missing or with `UPDATE_GOLDENS=1`) and `matchGolden` (never writes). Goldens live in `testing/golden/<batch>/__goldens__/`. They are compared by `*.golden.test.tsx` next to the views (Vitest) and by `test/*-golden.test.js` (node:test). The worked example is `views/donate/donate.golden.test.tsx`.
- **Page names for test harnesses.** Tests that still drive a page or a vm context by global names get them from `testing/page-names/` (mirrors that put a module's exports on the test world's window); no app module does. A stub a test puts on its window for the editor, marked or DOMPurify is what `app/page-vendors.ts` finds (`bindPageVendors`, `testing/page-vendors-window.js`).
- Also: `test/terminal-placement.test.js` (terminals across grid, tiles, cards, dock), `views/sidebar/overlays-detached-a.test.tsx` and its siblings (overlays with the sidebar detached), `views/git-graph/redraw.test.tsx` (what a draw keeps).
- Before saying a change is done, run `npm test`, `npm run typecheck` and `npm run lint` at the root, and look at the change in the running app.
