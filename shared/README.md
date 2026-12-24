# @axiboard/shared

Modules the desktop app and the phone app both use, written once here in TypeScript (`src/<name>.ts`):

- `remote-protocol`: the phone handshake and encryption.
- `session-config`: the options of a new session.
- `plan-parser`: `plan-tracker.md` and `todos.md` as data.
- `snooze`: snooze times.
- `git-graph-layout`: the lanes of the Git graph.
- `git-diff-model`, `text-search`, `file-icons`: staging part of a diff, find and replace, file icons.
- `usage-chart`: the Task Manager's memory and disk rings and the status bar's RAM and disk line.
- `file-selection`: ticking files in the Files tab and trashing them together.
- `git-change-actions`: discarding changes and adding to `.gitignore` from the Git tab's Changes, with the dialog texts.
- `star-tints`: the color of each pinned session's star.
- `pinned-order`: the order you give the starred projects and each project's pinned sessions by dragging them.
- `session-view-model`: how a list of sessions is filtered, sorted and grouped (the choices, their defaults and what each does), as the desktop's Session Overview and a project's Cards apply them.
- `donate`: the amounts of the donation box, the PayPal page each one opens, and when the box shows (an hour of use, then a month after its X).
- `knowledge-model`: the Node Knowledge tab's view of codebase-memory-mcp's answers (tables, symbols, the trace tree and its layout, impact, architecture, comparison).
- `actions-model`: the Git tab's Actions view (states and their words, what started a run, the run search, the job graph from the workflow file, the "Run workflow" fields, log lines).
- `repo-colors`: the color of each repository of a project, the same in every view of the Git tab and on both apps.
- `repo-selection`: which repositories the Git tab shows (one or several), and how their commits or pull requests merge into one list.
- `action-icons`: the icons of the actions that open something (a folder in the app, the file manager, the default application, a window of its own).
- `command-catalog-model`: the command catalog of a session (its tabs, the search, what a pick types into the session, when Run is allowed and what it asks first).
- `env-files-model`: the `local.sh` of a project and of its folders (the name, what a new one holds, and the loading rules the Preload tab shows).
- `prompt-improver-model`: the prompt improver (its settings and their checks, the improver prompt and its placeholders, the context block the app adds, reading the rewritten prompt from the reply).
- `markdown-links`: what a link of a Markdown file points at (a file, a section, the web), and the anchors of its headings.
- `terminal-links`: the file paths in a terminal's lines (xterm's buffer), which the desktop's terminal turns into links and the phone's terminal opens with a tap.
- `settings-model`: the catalog of the app's settings and the checks of every save. It needs `session-config`, `app-themes`, `settings-choices` and `settings-work`.
- `settings-choices`, `settings-work`: parts of that catalog: the lists of choices and the Features and Notifications tabs; who does the work (its fields, what is saved for a role, and what a save changes with it).
- `app-themes`, `app-theme-data`: the app themes (below).
- `notifications-model`: the notification center's boxes, what can be done in each, and its words.
- `send-model`: Send, from one device to others (its limits, who can receive, its words). It needs `notifications-model`.
- `earlier-messages`: the button that loads a conversation's earlier messages (how many it offers, and which number a press held and slid up is on).

Each one is an ES module with named exports, all in one `export { … };` statement at its end (in the order of the
API object the apps see), with no dependencies and nothing from the DOM or Node (`tsconfig.json`: lib ES2023, no
types; `npm run typecheck` checks it). A module that needs another imports it as
`import * as Name from './name'` or `import { a } from './name'`.

There is one copy of each module, this one. The desktop's pages and main process import these sources directly, by
relative path (bundled by Vite and esbuild). The phone app uses the same sources
as the package `@axiboard/shared` (`exports` maps `@axiboard/shared/<name>` to `src/<name>.ts`). Only the desktop's tests
run JavaScript built from each module (the types stripped by esbuild) from `testing/classic/`, made by
`testing/build-classic.mjs` before the tests and not committed: a classic script that sets the same global as the pages
once had (`SessionConfig`, `AppThemes`…, or the functions themselves for `plan-parser`, `snooze`, `git-graph-layout`,
`file-icons` and `earlier-messages`) and a CommonJS module when required. `test/shared-golden.test.js` checks that
the sources and those copies give the answers the JavaScript modules gave (`test/fixtures/shared-golden.json`).

A change here reaches both apps: the pre-push hook runs the typecheck and the lint of `companion/` against it, and `npm run check` its tests.

## App themes

The global setting `appTheme` is saved on the computer and read by both apps. `axiboard`, the default, is the
app's own look: `getAppTheme` gives null for it, `createRecolor(null)` changes nothing and the palettes are null.
`app-theme-data` holds the other themes (Visual Studio Code's built-in ones and community ones), whose sources and
licences are in `THEME-LICENSES.md`; the same notices are in `AppThemes.LICENSE_NOTICES`. The tests' classic copies load
`app-theme-data`, then `app-themes`, then `settings-model`, in that order.

- `listAppThemes()`, `getAppTheme(id)`, `isLight(theme)`.
- `accentOf(theme)`: the theme's accent. The accent setting is the default theme's alone.
- `createRecolor(theme)`: `color(value, property)` maps one colour of the app's dark palette to the theme,
  `text(css)` a style sheet, declarations or a value. `text` also puts the theme's accent in
  `--accent`, picks readable text on solid fills and leaves literal white boxes (QR code, web previews) white.
  `color` cannot know what is behind a colour: for text on an accent or status fill use `readableOn(fill)`.
- `regionColors(theme)`: side bar, activity bar, title bar, tabs, status bar, panel, widgets, inputs,
  buttons, badge, selection, hover, border and focus, to paint the regions as VS Code does.
- `terminalPalette(theme)`: a whole xterm.js theme: the terminals' colours.
- `editorPalette(theme)`: the editors' colours and the code's, as `tokens` and as `rules` by Lezer tag
  (`lezerTags(rule.tags, tags)`). `codeRules()` gives those rules' kinds and tags without a theme, in the same order,
  for code highlighted once and coloured by whatever theme is chosen later.
