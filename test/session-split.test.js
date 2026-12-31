// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Split = a new session beside this one (public/session-split.js): what the
// new session is launched with, the launch options remembered for that
// (sessionLaunchSpecs.v1), and the hooks the files shared with upstream carry.
// The app's launchers are stubbed; the pane the new session goes to is the
// caller's `place`.
const srcPaths = require('../testing/paths');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const read = (name) => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');
// Objects made inside the vm have its prototypes; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

/** The source of a top-level function: from its header to its closing brace. */
function body(source, header) {
  const start = source.indexOf(header);
  assert.ok(start !== -1, `${header} not found`);
  return source.slice(start, source.indexOf('\n}\n', start) + 3);
}

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const APP = '/Users/demo/app';
const DEFAULTS = { model: 'sonnet', permissionMode: 'plan', worktree: true };

/** session-split.js against stubs; `sessions` are what sessionMap knows. */
function load({ sessions = [], storage = memoryStorage() } = {}) {
  const calls = { defaults: [], launched: [], terminals: [], placed: [] };
  let clock = 1000;
  const context = vm.createContext({
    console,
    localStorage: storage,
    Date: { now: () => ++clock },
    sessionMap: new Map(sessions.map((s) => [s.sessionId, s])),
    openSessions: new Map(),
    // utils.js
    LAUNCH_CLIS: ['claude', 'codex', 'opencode'],
    harnessLabel: (id) => ({ claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' })[id] || id,
    resolveDefaultSessionOptions: async (project) => {
      calls.defaults.push(plain(project));
      return { ...DEFAULTS };
    },
    launchNewSession: async (project, options, opts) => {
      calls.launched.push(plain({ project, options, opts }));
      return 'NEW';
    },
    launchTerminalSession: async (project, opts) => {
      calls.terminals.push(plain({ project, opts }));
      return 'T2';
    },
    // session-window-host's items (Open in new window): none here. The module imports it (R23) where the script
    // checked typeof, so the test gives it.
    sessionWindowMenuItems: () => [],
  });
  vm.runInContext(legacyScript('session-split.js'), context);
  const run = (code) => vm.runInContext(code, context);
  const place = (id) => calls.placed.push(id);
  return { context, calls, run, place, storage };
}

test('a split keeps CLI, folder, project and track and drops worktree, fork and resume', async () => {
  const session = { sessionId: 'S1', projectPath: APP, projectId: 'p', trackId: 't', runtime: 'codex' };
  const { context, calls, place } = load({ sessions: [session] });
  const launched = {
    runtime: 'codex',
    codexModel: 'gpt-demo',
    codexSandbox: 'workspace-write',
    projectId: 'p',
    trackId: 't',
    worktree: true,
    worktreeName: 'wt-1',
    forkFrom: 'S0',
    resumeExisting: true,
    continueFrom: 'S0',
    scheduleId: 'sch-1',
    unattended: true,
    initialPrompt: 'Work on the todo',
    planItem: { line: 3 },
    // Who launched the session belongs to that launch: a split has no parent.
    launch: { launchedBy: 'S0', squadId: 'sq', squadName: 'codex-1' },
  };
  // The project a session is launched with can be a whole sidebar folder: only where it goes is kept.
  context.rememberLaunchSpec('S1', { projectPath: APP, projectId: 'p', trackId: 't', projectName: 'Demo', sessions: [{}] }, launched);

  const cleaned = context.cleanLaunchSpec(launched);
  assert.deepEqual(plain(cleaned), { runtime: 'codex', codexModel: 'gpt-demo', codexSandbox: 'workspace-write', projectId: 'p', trackId: 't' });
  assert.equal(launched.worktree, true, 'the options given are not changed');

  const spec = await context.splitSpecFor(session);
  assert.deepEqual(plain(spec), {
    project: { projectPath: APP, projectId: 'p', trackId: 't' },
    options: { runtime: 'codex', codexModel: 'gpt-demo', codexSandbox: 'workspace-write' },
  });
  assert.equal(calls.defaults.length, 0, 'the remembered options are used as they are');

  // Where the session is now wins over where it was launched (it was moved to another track).
  const moved = await context.splitSpecFor({ ...session, trackId: 't2' });
  assert.equal(moved.project.trackId, 't2');

  // Split starts the new session without taking the screen, then places it.
  const newId = await context.splitSession('S1', { place });
  assert.equal(newId, 'NEW');
  assert.deepEqual(calls.launched, [
    {
      project: { projectPath: APP, projectId: 'p', trackId: 't' },
      options: { runtime: 'codex', codexModel: 'gpt-demo', codexSandbox: 'workspace-write' },
      opts: { focus: false },
    },
  ]);
  assert.deepEqual(calls.placed, ['NEW']);
  assert.equal(calls.terminals.length, 0);
});

test('with nothing remembered the folder defaults and the session CLI are used', async () => {
  const opencode = { sessionId: 'S2', projectPath: APP, projectId: 'p', trackId: null, runtime: 'opencode' };
  const loose = { sessionId: 'S3', projectPath: '/Users/demo/loose' };
  const { context, calls } = load({ sessions: [opencode, loose] });
  const spec = await context.splitSpecFor(opencode);
  assert.deepEqual(calls.defaults, [{ projectPath: APP, projectId: 'p', trackId: null }]);
  // The folder defaults lose their worktree too: the split runs where the session runs.
  assert.deepEqual(plain(spec), {
    project: { projectPath: APP, projectId: 'p', trackId: null },
    options: { model: 'sonnet', permissionMode: 'plan', runtime: 'opencode' },
  });
  // A session outside every project, from before the CLI was recorded: Claude.
  const old = await context.splitSpecFor(loose);
  assert.deepEqual(plain(old), {
    project: { projectPath: '/Users/demo/loose', projectId: null, trackId: null },
    options: { model: 'sonnet', permissionMode: 'plan', runtime: 'claude' },
  });
});

test('launch specs follow a re-key and keep at most 200', async () => {
  const { context, run, storage } = load();
  assert.equal(run('SESSION_LAUNCH_SPECS_KEY'), 'sessionLaunchSpecs.v1');
  for (let i = 0; i <= 200; i++) context.rememberLaunchSpec(`S${i}`, { projectPath: APP }, { runtime: 'claude', model: `m${i}` });
  let saved = JSON.parse(storage.getItem('sessionLaunchSpecs.v1'));
  assert.equal(saved.v, 1);
  assert.equal(Object.keys(saved.specs).length, 200);
  assert.ok(!('S0' in saved.specs), 'the oldest goes');
  assert.deepEqual(saved.specs.S200.options, { runtime: 'claude', model: 'm200' });

  // Codex's real id (or a fork's) takes the spec of the temporary one.
  context.rekeyLaunchSpec('S200', 'REAL');
  saved = JSON.parse(storage.getItem('sessionLaunchSpecs.v1'));
  assert.ok(!('S200' in saved.specs));
  const spec = await context.splitSpecFor({ sessionId: 'REAL', projectPath: APP });
  assert.equal(spec.options.model, 'm200');

  // Unreadable or invalid saved specs read as none.
  for (const raw of ['{nope', 'null', '[]', '{"v":1,"specs":[]}']) {
    const other = load({ storage: memoryStorage({ 'sessionLaunchSpecs.v1': raw }), sessions: [{ sessionId: 'X', projectPath: APP, runtime: 'codex' }] });
    const fallback = await other.context.splitSpecFor({ sessionId: 'X', projectPath: APP, runtime: 'codex' });
    assert.equal(fallback.options.runtime, 'codex', raw);
    assert.equal(other.calls.defaults.length, 1, raw);
    other.context.rememberLaunchSpec('Y', { projectPath: APP }, { runtime: 'claude' });
    assert.deepEqual(Object.keys(JSON.parse(other.storage.getItem('sessionLaunchSpecs.v1')).specs), ['Y'], raw);
  }
});

test('a plain terminal splits into a new terminal in the same folder', async () => {
  const terminal = { sessionId: 'T1', type: 'terminal', projectPath: '/Users/demo/app/api', projectId: 'p', trackId: 't' };
  const { context, calls, place } = load({ sessions: [terminal] });
  const newId = await context.splitSession('T1', { direction: 'down', place });
  assert.equal(newId, 'T2');
  assert.deepEqual(calls.terminals, [{ project: { projectPath: '/Users/demo/app/api', projectId: 'p', trackId: 't' }, opts: { show: false } }]);
  assert.equal(calls.launched.length, 0);
  assert.deepEqual(calls.placed, ['T2']);
  // An unknown session, or a launch that fails, places nothing.
  assert.equal(await context.splitSession('nope', { place }), null);
  context.launchTerminalSession = async () => undefined;
  assert.equal(await context.splitSession('T1', { place }), null);
  assert.deepEqual(calls.placed, ['T2']);
});

test('the session menu offers Split, Split right and Split down, each with what it starts', () => {
  const { context } = load();
  const labels = (items) => plain(items).map((item) => item.label || (item.sep ? '—' : ''));
  const claude = { sessionId: 'S1', projectPath: APP, runtime: 'claude' };
  const terminal = { sessionId: 'T1', projectPath: APP, type: 'terminal' };
  for (const session of [claude, terminal]) {
    const items = context.splitMenuItems(session);
    assert.deepEqual(labels(items), ['Split', 'Split right', 'Split down', '—']);
    // No more "New split session with configuration…": each split's submenu has the kinds.
    for (const item of items.slice(0, 3)) {
      assert.deepEqual(labels(item.submenu), ['Like this session', '—', 'Claude Code', 'Codex', 'OpenCode', 'Terminal', '—', 'Claude Code, configure…', 'Codex, configure…', 'OpenCode, configure…']);
    }
  }
  // "Like this session" says what that is.
  assert.equal(context.splitMenuItems(claude)[0].submenu[0].hint, 'Claude Code');
  assert.equal(context.splitMenuItems(terminal)[0].submenu[0].hint, 'Terminal');
  // Marked, so the Session Overview can put its own in their place.
  assert.ok(context.splitMenuItems(claude).every((item) => item.splitItem === true));
  // Nothing for an archived session (its pane would be pruned) or no session.
  assert.deepEqual(labels(context.splitMenuItems({ sessionId: 'S4', projectPath: APP, archived: 1 })), []);
  assert.deepEqual(labels(context.splitMenuItems(null)), []);
});

test("each kind in a split's submenu starts that kind, in the direction of its split", async () => {
  const session = { sessionId: 'S1', projectPath: APP, projectId: 'p', trackId: 't', runtime: 'claude' };
  const { context, calls } = load({ sessions: [session] });
  const started = [];
  context.splitSession = (id, options) => {
    started.push(plain({ id, ...options }));
    return Promise.resolve('X');
  };
  const down = context.splitMenuItems(session)[2].submenu;
  const pick = (label) => down.find((item) => item.label === label).onClick();
  for (const label of ['Like this session', 'Codex', 'Terminal', 'OpenCode, configure…']) pick(label);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    started.map((s) => [s.id, s.direction, s.kind]),
    [
      ['S1', 'down', null],
      ['S1', 'down', { runtime: 'codex' }],
      ['S1', 'down', { terminal: true }],
      ['S1', 'down', { runtime: 'opencode', configure: true }],
    ],
  );
  assert.equal(calls.launched.length, 0);
});

test('a split offers a terminal in each folder of the project, as the New session menu does', async () => {
  const project = { id: 'p', root: '/Users/demo/Axiboard/shop', folders: [{ path: APP }, { path: '/work/api' }] };
  const session = { sessionId: 'S1', projectPath: APP, projectId: 'p', trackId: 't', runtime: 'claude' };
  const { context, calls, place } = load({ sessions: [session] });
  context.projectForSession = (s) => (s.projectId === 'p' ? { project, byCwd: false } : null);
  const started = [];
  const terminals = (from) =>
    plain(
      context.splitKindItems(from, (kind) => {
        started.push(plain(kind));
      }),
    ).filter((item) => item.label === 'Terminal');
  // The session's folder first, then the project folder (no folder beside it) and the others, each once.
  assert.deepEqual(
    terminals(session).map((item) => item.hint),
    ['in demo/app', '', 'in work/api'],
  );
  for (const item of context
    .splitKindItems(session, (kind) => {
      started.push(plain(kind));
    })
    .filter((i) => i.label === 'Terminal'))
    item.onClick();
  assert.deepEqual(started, [{ terminal: true }, { terminal: true, path: project.root }, { terminal: true, path: '/work/api' }]);
  // It opens there, filed where the session is.
  assert.equal(await context.splitSession('S1', { place, kind: started[2] }), 'T2');
  assert.deepEqual(calls.terminals.at(-1), { project: { projectPath: '/work/api', projectId: 'p', trackId: 't' }, opts: { show: false } });
  await context.splitSession('S1', { place, kind: started[0] });
  assert.equal(calls.terminals.at(-1).project.projectPath, APP);
  // A terminal's split has them too.
  assert.equal(terminals({ ...session, type: 'terminal' }).length, 3);
  // One row, as before, with no project, or with a project that is the session's folder only.
  assert.deepEqual(
    terminals({ ...session, projectId: null }).map((item) => item.hint),
    [undefined],
  );
  project.folders = [];
  assert.deepEqual(
    terminals({ ...session, projectPath: project.root }).map((item) => item.hint),
    [undefined],
  );
});

test('a split of another kind runs in the same folder, project and track', async () => {
  const session = { sessionId: 'S1', projectPath: APP, projectId: 'p', trackId: 't', runtime: 'claude' };
  const { context, calls, place } = load({ sessions: [session] });
  context.rememberLaunchSpec('S1', { projectPath: APP, projectId: 'p', trackId: 't' }, { runtime: 'claude', model: 'opus' });
  // Another CLI: the folder's defaults with that CLI, never this session's launch options.
  assert.equal(await context.splitSession('S1', { kind: { runtime: 'codex' }, place }), 'NEW');
  assert.deepEqual(calls.launched[0], {
    project: { projectPath: APP, projectId: 'p', trackId: 't' },
    options: { ...DEFAULTS, runtime: 'codex' },
    opts: { focus: false },
  });
  // A plain terminal from an agent's session.
  assert.equal(await context.splitSession('S1', { kind: { terminal: true }, place }), 'T2');
  assert.deepEqual(calls.terminals[0], { project: { projectPath: APP, projectId: 'p', trackId: 't' }, opts: { show: false } });
  // A terminal can split into an agent.
  const terminal = { sessionId: 'T1', type: 'terminal', projectPath: APP, projectId: 'p' };
  context.sessionMap.set('T1', terminal);
  assert.equal(await context.splitSession('T1', { kind: { runtime: 'claude' }, place }), 'NEW');
  assert.equal(calls.launched[1].options.runtime, 'claude');
  assert.deepEqual(calls.placed, ['NEW', 'T2', 'NEW']);
  // A kind it does not know is "like this session".
  assert.equal(await context.splitSession('S1', { kind: { runtime: 'gpt' }, place }), 'NEW');
  assert.equal(calls.launched[2].options.model, 'opus');
});

test("a split's configure… opens the New session form for that CLI, filled in only for the session's own", async () => {
  const session = { sessionId: 'S1', projectPath: APP, projectId: 'p', trackId: 't', runtime: 'claude' };
  const { context, calls, place } = load({ sessions: [session] });
  context.rememberLaunchSpec('S1', { projectPath: APP, projectId: 'p', trackId: 't' }, { runtime: 'claude', model: 'opus' });
  const forms = [];
  context.SessionConfig = { normalizeOverrides: (runtime, value) => value };
  context.showNewSessionDialog = async (project, runtime, { overrides, onStart }) => {
    forms.push(plain({ project, runtime, overrides }));
    await onStart({ runtime, model: 'x' });
  };
  assert.equal(await context.splitSession('S1', { kind: { runtime: 'codex', configure: true }, place }), null);
  assert.equal(await context.splitSession('S1', { kind: { runtime: 'claude', configure: true }, place }), null);
  assert.deepEqual(
    forms.map((f) => [f.runtime, f.overrides.model ?? null, f.overrides.worktree]),
    [
      ['codex', null, false],
      ['claude', 'opus', false],
    ],
  );
  assert.deepEqual(forms[0].project, { projectPath: APP, projectId: 'p', trackId: 't' });
  assert.deepEqual(
    calls.launched.map((l) => l.options.runtime),
    ['codex', 'claude'],
  );
  assert.deepEqual(calls.placed, ['NEW', 'NEW']);
});

test('a plain terminal can start without being shown and gives its id', async () => {
  // launchTerminalSession is TypeScript now (views/dialogs/session-launch.ts): it reads the page's globals
  // (window.crypto, the maps of the app shell, openRawTerminalSession...) when it runs.
  const opened = [];
  const saved = Object.fromEntries(['window', 'pendingSessions', 'sessionMap', 'cachedProjects', 'cachedAllProjects'].map((name) => [name, Object.hasOwn(globalThis, name) ? { value: globalThis[name] } : null]));
  Object.assign(globalThis, {
    pendingSessions: new Map(),
    sessionMap: new Map(),
    cachedProjects: [],
    cachedAllProjects: [],
    window: {
      crypto: { randomUUID: () => 'T9' },
      refreshSidebar() {},
      pollActiveSessions() {},
      openRawTerminalSession: async (session, opts) => {
        opened.push({ id: session.sessionId, opts });
        return { ok: true };
      },
    },
  });
  // R23e: it imports the page functions it calls; launchCalls is the module's seam for them.
  const launch = require(srcPaths.file('src/renderer/views/dialogs/session-launch.ts'));
  const savedCalls = { ...launch.launchCalls };
  Object.assign(launch.launchCalls, {
    injectPendingIntoTree() {},
    refreshSidebar() {},
    pollActiveSessions() {},
    openRawTerminalSession: (...args) => globalThis.window.openRawTerminalSession(...args),
  });
  try {
    const { launchTerminalSession } = launch;
    assert.equal(await launchTerminalSession({ projectPath: APP }, { show: false }), 'T9');
    assert.equal(await launchTerminalSession({ projectPath: APP }), 'T9');
    assert.deepEqual(plain(opened), [
      { id: 'T9', opts: { show: false } },
      { id: 'T9', opts: { show: true } },
    ]);
    globalThis.window.openRawTerminalSession = async () => ({ ok: false, error: 'no shell' });
    assert.equal(await launchTerminalSession({ projectPath: APP }), undefined);
  } finally {
    Object.assign(launch.launchCalls, savedCalls);
    for (const [name, was] of Object.entries(saved)) {
      if (was) globalThis[name] = was.value;
      else delete globalThis[name];
    }
  }
});

test('the split hooks are in place', () => {
  // R24: the page's module entry as the classic tag of its bundle, its vendor tags where they were (testing/classic/pages.js).
  const html = require('../testing/classic/pages').withVendorTags(read('index.html'), 'index');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((match) => match[1]);
  const at = (name) => scripts.indexOf(name);
  // showSession, the layout model and the split (src/renderer/terminal, views/tiles, views/split)
  // come from the islands bundle, before every classic script.
  assert.equal(at('tile-layout-model.js'), -1);
  assert.equal(at('session-split.js'), -1);
  // The view is in the islands bundle too (views/tiles/tile-view.ts): no tag.
  assert.equal(at('tile-view.js'), -1);
  assert.ok(at('islands-index.js') !== -1);
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(head.includes('<link rel="stylesheet" href="tiles.css">'));

  // showSession, in the single view, once the terminal is visible and fitted.
  // (R23c: showSessionNow, the base of showSession's chain; syncTileLayout is the tiles', given to the terminals.)
  const show = body(read('terminal-manager.js'), 'function showSessionNow(');
  assert.ok(show.includes('  if (app.gridViewActive) showInGrid(sessionId, entry);\n  else showAlone(sessionId, entry, session);\n'), show);
  const alone = body(read('terminal-manager.js'), 'function showAlone(');
  assert.ok(alone.includes('  fitAndScroll(entry);\n  terminalHost.tiles.syncTileLayout(sessionId);\n'), alone);
  // launchNewSession remembers what each session was launched with.
  // (app/shell/open-session.ts since R22a; the options are put together by launchOptionsOf.)
  // (R23c: launchNewSessionNow, the base of launchNewSession's chain; rememberLaunchSpec is imported.)
  const launch = body(fs.readFileSync(srcPaths.file('src/renderer/app/shell/open-session.ts'), 'utf8'), 'async function launchNewSessionNow(');
  const hook = launch.indexOf('  rememberLaunchSpec(sessionId, project, options);');
  const optionsAt = launch.indexOf('  const options = launchOptionsOf(project, sessionOptions);');
  assert.ok(optionsAt !== -1 && hook > optionsAt, launch);
  assert.ok(hook < launch.indexOf('window.api.openTerminal('), launch);
  // The session menu, before Star.
  // (views/projects/menus-items.ts since R20a: sessionMenuItems takes these rows from sessionStateItems.)
  const menu = body(fs.readFileSync(srcPaths.file('src/renderer/views/projects/menus-items.ts'), 'utf8'), 'function sessionStateItems(');
  const spread = menu.indexOf('...(E.splitMenuItems ? E.splitMenuItems(session) : []),');
  assert.ok(spread !== -1 && spread < menu.indexOf("session.starred ? 'Unpin session'"), menu);
  // The new session dialog takes a filled form and a start of the caller's.
  const dialogs = fs.readFileSync(srcPaths.file('src/renderer/views/dialogs/dialogs.tsx'), 'utf8');
  const launch2 = fs.readFileSync(srcPaths.file('src/renderer/views/dialogs/session-launch.ts'), 'utf8');
  // (The signatures are put together from parts: a whole one in a string reads as code, and its parameters as unused.)
  const signature = (name, params, returns) => ['export async function ', name, '(', params, '): ', returns, ' {'].join('');
  assert.ok(dialogs.includes(signature('showNewSessionDialog', "project: LaunchProject, runtime = 'claude', { overrides, onStart, agentId = '' }: NewSessionOptions = {}", 'Promise<void>')));
  assert.ok(launch2.includes(signature('launchTerminalSession', 'project: LaunchProject, { show = true }: { show?: boolean } = {}', 'Promise<string | undefined>')));
});
