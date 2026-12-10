# testing/page-names: the page globals, for the tests only (R23g)

Until R23g the renderer's modules published their functions and values on `window` (`facade()`, `publishValue()`,
`installPageGlobals()`, the `define…Globals` functions), where the classic scripts read them by name. No module
does it any more: the page's code imports. Many harnesses still drive a page by those names (a golden calls
`window.renderProjectGitTab(...)`, a world stubs `window.openSession` and records the calls), so the tests put them
back from here, from the same module exports, never from a copy.

- `testing/page-names/<path under src/renderer>.ts` mirrors the module that published them, and exports, under
  the name of that module's install function (`installSchedules`, `defineOverviewGlobals`...), a publisher
  `(target = window) => void` that defines the same names on `target`, with the same values.
- `testing/islands-build.js` (a page's islands entry in jsdom) calls the publisher of each install the entry
  calls, in the entry's order, once the entry has run.
- `testing/renderer-classic.js` (modules run as classic scripts) calls the publisher of each `install` it runs,
  and takes a `globals` function from here when the module no longer has it.
- A vitest test imports the publisher it needs.
- `testing/page-names/publish.ts` has the helpers the mirrors use: `publishValues`, `publishAccessor` (a name bound to a
  module's state), `publishVariable` and `defineOwnFunctions(target, own)`: the module's `own`/`calls` table (the
  functions it calls through, at call time) as accessors, so a stub a test assigns to a name is the one the module calls.
- A module whose install only published names has none in production any more (its call is gone from
  `islands/index.tsx`); its mirror keeps the install's name, and `testing/renderer-classic.js` and
  `testing/terminal-classic.js` call it for the `install` they are given.
- `app/page-globals.ts` is what `app/page-globals.ts` of the renderer was until R23g: `installPageGlobals(helpers, target)`
  publishes the globals of the pages' classic helper scripts (utils.js, icons.js, tool-window.js, the window's copies of
  `shared` and `src/common`: `TextSearch`, `SessionConfig`, `ICONS`, `FILE_ICON_THEME`...), from the TypeScript
  modules, in the order given. `testing/islands-build.js` calls it first for a page's islands entry, with the helper scripts
  that page loaded (`removedTags` of `testing/classic/pages.js`: the order of its old tags), before the other publishers.
  A harness that runs a page's scripts instead of its islands bundle gets `utils.js`, `icons.js` and `tool-window.js` built
  from the same modules (`testing/page-helpers.js`, found through `classicFile`, `legacyOrClassic` and the harness path
  resolvers), and the copies testing/build-classic.mjs makes in `testing/classic/` for the rest.
- `testing/action-icons-world.js`: ui/icons.ts has no window read; a test bundle's `ICONS` draws the three action icons from
  the world's `window.ActionIcons`, and empty when the world loaded no `action-icons.js` (as several goldens of the project
  page record), through the module's seam `useActionIconSource`.

The editor, marked and DOMPurify (R23g part c) go the other way: the modules ask the registry `src/renderer/app/page-vendors.ts`
(`pageEditor()`, `pageMarked()`, `pageDomPurify()`, `pageProjectOpener()`), which the islands entry fills
(`app/install-page-vendors.ts`), and a test world that stubs `window.createCodeEditor`, `window.DOMPurify`... binds the
registry to its window: `testing/page-vendors-window.js` in the esbuild test bundles, `app/page-vendors-window.ts` here
(vitest aliases every import of the registry to it; a node test that requires modules directly requires it).
