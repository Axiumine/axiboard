# Golden harness

Proves that a React component gives the same output as the legacy DOM view for the same inputs: normalized HTML, `window.api` calls, and whatever else you put in the snapshot (saved state, dialogs).

1. Load the legacy view: `const legacy = await loadLegacy({ page: 'index', scripts: ['utils.js', 'my-view.js'], localStorage, results, globals })`. The scripts run in tag order in one jsdom window, with a fake clock, a seeded `Math.random`, in-memory storage and a recording `window.api`. `upTo: 'x.js'` loads the prefix; xterm and the CodeMirror bundle are skipped (pass stubs through `globals`).
2. Drive it: `await legacy.click(sel)`, `.input(sel, text)`, `.change(sel, value)`, `.keydown(sel, key, mods)`, `.tick(ms)`, `.emit('onX', ...args)`, `.run(win => win.openX())` for a page function. Read lexical globals with `legacy.eval('name')`.
3. Capture: `expectGolden('my-view-case', legacy.snapshot('#root'))`, `{html, calls}` (calls since the last snapshot); `html` and `…Html` strings are stored as lines. Goldens go in `__goldens__/` beside the test (or `{dir}`); they are written when missing or with `UPDATE_GOLDENS=1`. Commit them before the rewrite.
4. Render the component the same way: `const react = await renderReact(h(MyView, props), { localStorage, results })`, the same interactions (inside `act`), then `matchGolden('my-view-case', react.snapshot('#root'))`, which never writes. `await react.unmount()`; `legacy.close()`.
5. `normalizeHtml(node, { ignoreAttrs, skip, whitespace, formState })` sorts attributes, classes and styles, drops comments and adds `@value`/`@checked` for form controls.
6. Guard the test with `{ skip: missingDeps() }` so it skips while jsdom or React are not installed. The first worked example is the donation box: `src/renderer/views/donate` and its `donate.golden.test.tsx`.
