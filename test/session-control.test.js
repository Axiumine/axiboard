// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session may do to others through Axiboard's tools. The app around
// the core is a fake that does what the real one does, in the same order:
// rows as db.js has them, live sessions as session-states.js shows them, a
// launcher that saves the new session's link before it resolves, and id
// changes that reach the rows before their event. Where a project's sessions
// start is the real projects.js, and so are the options of each CLI.
// session-control-live.test.js has the details of ids, states and waits, and
// session-control-tools.test.js those of schemas and arguments.
const srcPaths = require('../testing/paths');
const { SETTINGS, PROJECTS, createApp, NOT_OPEN, TURNED_OFF } = require('./helpers/session-control-app');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const realProjects = require(srcPaths.file('projects'));
const sessionConfig = require(srcPaths.file('public/session-config'));
const { createSessionLauncher } = require(srcPaths.file('remote-launch'));
const claude = require(srcPaths.file('harnesses/claude'));
const codex = require(srcPaths.file('harnesses/codex'));

// --- start_session: what starts ---

test("start_session defaults to the caller's project and folder", async () => {
  const app = createApp();
  const value = await app.start();
  assert.deepEqual(app.launches, [
    {
      spec: {
        mode: 'new',
        projectPath: '/Users/demo/app',
        projectId: 'p1',
        trackId: 't1',
        runtime: 'claude',
        initialPrompt: 'Task:\nDo the work',
        options: sessionConfig.resolveOptions('claude', SETTINGS, {}),
      },
      trusted: { launch: { launchedBy: 'lead', squadId: 'squad-1', squadName: 'claude-1' }, renewTrust: true },
    },
  ]);
  assert.deepEqual(value, {
    sessionId: 'new-2',
    name: 'claude-1',
    projectId: 'p1',
    projectName: 'App',
    folder: '/Users/demo/app',
    cli: 'claude',
  });
  assert.deepEqual(app.saved, [['lead', { launchedBy: null, squadId: 'squad-1', squadName: 'lead' }]]);
  assert.deepEqual(app.link('new-2'), { launchedBy: 'lead', squadId: 'squad-1', squadName: 'claude-1' });
});

test("the CLI is the caller's unless another is chosen", async () => {
  const app = createApp();
  app.open('cx', { runtime: 'codex' });
  assert.equal((await app.start({}, 'cx')).cli, 'codex');
  assert.equal((await app.start({ cli: 'opencode' }, 'cx')).cli, 'opencode');
  app.open('old', { runtime: null });
  assert.equal((await app.start({}, 'old')).cli, 'claude', "a session from before the CLI was recorded is Claude's");
  assert.deepEqual(
    app.launches.map((l) => l.spec.runtime),
    ['codex', 'opencode', 'claude'],
  );
});

test('a caller without a project starts sessions without one', async () => {
  const app = createApp();
  app.open('loose', { projectPath: '/Users/demo/loose' });
  const value = await app.start({}, 'loose');
  assert.deepEqual([value.projectId, value.projectName, value.folder], [null, null, '/Users/demo/loose']);
  assert.deepEqual([app.launches[0].spec.projectId, app.launches[0].spec.trackId], [null, null]);
});

test("the caller's project is its row's, else that of its live state, else the one whose root has its folder", async () => {
  // [row or null, live state, where a session with nothing chosen starts]
  const cases = [
    [{ projectId: 'p2', trackId: 't3' }, { projectId: 'p1', trackId: 't1' }, ['p2', 't3', '/Users/demo/app']], // moved while running
    [{ projectId: 'p1', trackId: 'deleted' }, {}, ['p1', null, '/Users/demo/app']],
    [{}, { projectId: 'p2', trackId: 't3' }, ['p1', null, '/Users/demo/app']], // taken out of p2 while running
    [{ projectId: 'deleted', trackId: 't1' }, {}, ['p1', 't1', '/Users/demo/app']],
    [null, { projectId: 'p2', trackId: 't3' }, ['p2', 't3', '/Users/demo/app']],
    [null, { projectId: 'deleted' }, ['p1', null, '/Users/demo/app']],
    [null, {}, ['p1', null, '/Users/demo/app']],
    [null, { projectPath: '/Users/demo/app/packages/ui' }, ['p1', null, '/Users/demo/app/packages/ui']],
    [null, { projectPath: '/Users/demo/finished/docs' }, ['p4', null, '/Users/demo/finished/docs']], // as in the app, archived too
    // Not in a root: an attached folder, another folder with a similar name, and none of them.
    [null, { projectPath: '/Users/demo/app-api' }, [null, null, '/Users/demo/app-api']],
    [null, { projectPath: '/Users/demo/app-two' }, [null, null, '/Users/demo/app-two']],
    [{}, { projectPath: '/Users/demo/loose' }, [null, null, '/Users/demo/loose']],
  ];
  for (const [row, state, expected] of cases) {
    const app = createApp();
    app.open('caller', state);
    if (row) app.row('caller', row);
    assert.deepEqual(await placeFor({}, app, 'caller'), expected, JSON.stringify([row, state]));
  }
});

test("without links, the project of an unfiled caller's folder is the one the app shows it in", async () => {
  const named = (id, root) => ({ id, name: id, root, status: 'active', defaultCwd: null, folders: [], tracks: [] });
  const outer = named('outer', '/Users/demo/app');
  const inner = named('inner', '/Users/demo/app/inner');
  // [projects, the caller's folder, the project]
  const cases = [
    [[outer, inner], '/Users/demo/app/inner/src', 'outer'], // the first one, even if another is closer
    [[inner, outer], '/Users/demo/app/inner/src', 'inner'],
    [[inner, outer], '/Users/demo/app/inner', 'inner'],
    [[inner, outer], '/Users/demo/app/inner2', 'outer'],
    [[outer, inner], '/Users/demo/app', 'outer'],
    [[outer], '/Users/demo/app2', null],
    [[outer], '/Users/demo/app2/app', null],
    [[outer], '/Users/demo', null],
    [[outer], '/Users/demo/app/', 'outer'],
    [[outer], '/Users/demo/other/../app/./src/', 'outer'],
    [[outer], '/Users/demo/app/../app2', null],
    [[named('slash', '/Users/demo/app/')], '/Users/demo/app', 'slash'],
    [[named('dots', '/Users/demo/x/../app')], '/Users/demo/app/src', 'dots'],
    [[named('dots', '/Users/demo/app/..')], '/Users/demo/other', 'dots'],
    [[named('top', '/')], '/Users/demo/app', 'top'],
  ];
  for (const [projectRows, projectPath, expected] of cases) {
    const what = `${projectPath} with ${projectRows.map((row) => row.root)}`;
    assert.equal(realProjects.projectForCwd(projectPath, projectRows)?.id ?? null, expected, `the app: ${what}`);
    const app = createApp({ projectRows });
    app.open('unfiled', { projectPath });
    assert.equal((await app.start({}, 'unfiled')).projectId, expected, what);
    assert.equal((await app.call('unfiled', 'list_sessions')).value.find((s) => s.sessionId === 'unfiled').projectId, expected, what);
  }
});

test("the caller's project by its folder counts for tracks, names, folders and lists", async () => {
  const unfiled = () => {
    const app = createApp();
    app.open('unfiled', { projectPath: '/Users/demo/app/docs' });
    return app;
  };
  assert.deepEqual(await placeFor({ track: 'api' }, unfiled(), 'unfiled'), ['p1', 't2', '/Users/demo/app-api']);
  assert.deepEqual(await placeFor({ folder: '/Users/demo/shared' }, unfiled(), 'unfiled'), ['p1', null, '/Users/demo/shared']);
  assert.deepEqual(await placeFor({ folder: '/Users/demo/third' }, unfiled(), 'unfiled'), ['p3', null, '/Users/demo/third']);
  assert.equal(await unfiled().refused({ track: 'Docs' }, 'unfiled'), 'No track named "Docs" in App.');

  const projectRows = [{ ...PROJECTS[2], id: 'first', name: 'app' }, ...PROJECTS];
  const app = createApp({ projectRows });
  app.open('unfiled', { projectPath: '/Users/demo/app/docs' });
  assert.equal((await placeFor({ project: 'APP' }, app, 'unfiled'))[0], 'p1', "of two with one name, the caller's");

  const listing = unfiled();
  listing.projectSessions.p1 = [{ sessionId: 'unfiled', modified: '2026-01-01T00:00:00.000Z', runtime: 'claude', projectPath: '/Users/demo/app/docs' }];
  const project = (await listing.call('unfiled', 'list_sessions', { scope: 'project' })).value;
  assert.deepEqual(
    project.map((s) => [s.sessionId, s.projectId, s.projectName]),
    [['unfiled', 'p1', 'App']],
  );
  const squad = (await listing.call('unfiled', 'list_sessions')).value;
  assert.deepEqual(
    squad.map((s) => [s.sessionId, s.projectId, s.projectName]),
    [['unfiled', 'p1', 'App']],
  );
});

test('only a CLI session running in this app can start others', async () => {
  const app = createApp();
  assert.equal(await app.refused({}, 'unknown'), NOT_OPEN);
  assert.equal(await app.refused({}, null), NOT_OPEN);
  app.open('gone', { exited: true });
  assert.equal(await app.refused({}, 'gone'), NOT_OPEN);
  app.open('shell', { type: 'terminal', runtime: null });
  assert.equal(await app.refused({}, 'shell'), NOT_OPEN);
});

// --- start_session: where it starts ---

/** Where a start with `args` goes: [projectId, trackId, folder]. */
async function placeFor(args, app = createApp(), caller = 'lead') {
  const value = await app.start(args, caller);
  const { spec } = app.launches.at(-1);
  assert.equal(value.projectId, spec.projectId);
  assert.equal(value.folder, spec.projectPath);
  return [spec.projectId, spec.trackId, spec.projectPath];
}

test('start_session finds a project by name or id, and uses its folder', async () => {
  const app = createApp();
  const value = await app.start({ project: 'OTHER' });
  assert.deepEqual([value.projectId, value.projectName, value.folder], ['p2', 'other', '/Users/demo/other-code']);
  assert.deepEqual(await placeFor({ projectId: 'p2' }), ['p2', null, '/Users/demo/other-code']);
  assert.deepEqual(await placeFor({ projectId: 'p3', project: 'other' }), ['p3', null, '/Users/demo/third'], 'the id wins');
  assert.deepEqual(await placeFor({ project: 'app' }), ['p1', null, '/Users/demo/app'], "a project that is named never takes the caller's track");
});

test('a project that does not exist, or is archived, is refused', async () => {
  const app = createApp();
  assert.equal(await app.refused({ project: 'nope' }), 'No project named "nope".');
  assert.equal(await app.refused({ projectId: 'p9', project: 'other' }), 'No project named "p9".');
  assert.equal(await app.refused({ project: 'Finished' }), 'No project named "Finished".');
  assert.equal(await app.refused({ projectId: 'p4' }), 'No project named "p4".');
  assert.equal(await app.refused({ project: '' }), 'No project named "".');
});

test("of several projects with one name, the caller's is used, else the first, and archived ones never", async () => {
  const named = (id, name, status = 'active') => ({ id, name, root: `/Users/demo/${id}`, status, defaultCwd: null, folders: [], tracks: [] });
  const projectRows = [named('a', 'same', 'done'), named('b', 'Same'), named('p1', 'SAME'), named('c', 'same')];
  assert.equal((await placeFor({ project: 'same' }, createApp({ projectRows })))[0], 'p1');
  const app = createApp({ projectRows });
  app.open('loose');
  assert.equal((await placeFor({ project: 'same' }, app, 'loose'))[0], 'b');
});

test("a track is found by name or id in the project that was named, else in the caller's", async () => {
  assert.deepEqual(await placeFor({ track: 'API' }), ['p1', 't2', '/Users/demo/app-api']);
  assert.deepEqual(await placeFor({ trackId: 't2', track: 'Web' }), ['p1', 't2', '/Users/demo/app-api'], 'the id wins');
  assert.deepEqual(await placeFor({ project: 'other', track: 'web' }), ['p2', 't3', '/Users/demo/other-wt']);
  assert.deepEqual(await placeFor({ projectId: 'p2', trackId: 't3' }), ['p2', 't3', '/Users/demo/other-wt']);
});

test('a track that is not in the project is refused, with its name', async () => {
  const app = createApp();
  assert.equal(await app.refused({ track: 'Docs' }), 'No track named "Docs" in App.');
  assert.equal(await app.refused({ trackId: 't3' }), 'No track named "t3" in App.');
  assert.equal(await app.refused({ project: 'OTHER', trackId: 't1', track: 'Web' }), 'No track named "t1" in other.');
  app.open('loose', { projectPath: '/Users/demo/loose' });
  assert.equal(await app.refused({ track: 'Web' }, 'loose'), 'No track named "Web" in this project.');
  assert.equal(await app.refused({ trackId: 't1' }, 'loose'), 'No track named "t1" in this project.');
});

test('a caller in an archived project still starts sessions there', async () => {
  const app = createApp();
  app.open('late', { projectPath: '/Users/demo/finished' });
  app.row('late', { projectId: 'p4' });
  assert.deepEqual(await placeFor({}, app, 'late'), ['p4', null, '/Users/demo/finished']);
  assert.deepEqual(await placeFor({ folder: '/Users/demo/finished' }, app, 'late'), ['p4', null, '/Users/demo/finished']);
});

test('with a project or a track, a folder of that project changes only the folder', async () => {
  assert.deepEqual(await placeFor({ project: 'other', folder: '/Users/demo/other-wt' }), ['p2', null, '/Users/demo/other-wt']);
  assert.deepEqual(await placeFor({ projectId: 'p2', trackId: 't3', folder: '/Users/demo/other' }), ['p2', 't3', '/Users/demo/other']);
  assert.deepEqual(await placeFor({ track: 'Api', folder: '/Users/demo/shared' }), ['p1', 't2', '/Users/demo/shared'], 'another project may have it too');
  for (const folder of ['/Users/demo/app/packages/ui', '/Users/demo/app-api/src']) {
    const app = createApp();
    app.sessionFolders.add(folder);
    assert.deepEqual(await placeFor({ project: 'App', folder }, app), ['p1', null, folder], 'inside its root or an attached folder');
  }
});

test('with a project or a track, a known folder outside that project is refused', async () => {
  const app = createApp();
  app.sessionFolders.add('/Users/demo/app-two');
  const outside = [
    [{ project: 'OTHER', folder: '/Users/demo/app' }, 'The folder /Users/demo/app is not in other.'], // even the caller's own
    [{ projectId: 'p2', trackId: 't3', folder: '/Users/demo/app-api' }, 'The folder /Users/demo/app-api is not in other.'],
    [{ track: 'Api', folder: '/Users/demo/third' }, 'The folder /Users/demo/third is not in App.'],
    [{ trackId: 't1', folder: '/Users/demo/other' }, 'The folder /Users/demo/other is not in App.'],
    [{ project: 'app', folder: '/Users/demo/app-two' }, 'The folder /Users/demo/app-two is not in App.'],
    [{ project: 'App', folder: '/Users/demo/app/../third' }, 'The folder /Users/demo/app/../third is not in App.'],
  ];
  for (const [args, error] of outside) assert.equal(await app.refused(args), error);
  assert.deepEqual(app.link('lead'), { launchedBy: null, squadId: null, squadName: null });
  // Its own sentence comes first, whatever the project.
  for (const args of [{ project: 'other' }, { track: 'Api' }, { project: 'nope' }]) {
    assert.equal(await app.refused({ ...args, folder: '/Users/demo/elsewhere' }), 'Axiboard does not know the folder /Users/demo/elsewhere.');
  }
});

test("a project's default folder and its tracks' folders are in it wherever they are, but not what is inside them", async () => {
  const projectRows = [
    ...PROJECTS,
    {
      id: 'p5',
      name: 'Apart',
      root: '/Users/demo/apart',
      status: 'active',
      defaultCwd: '/Users/demo/default',
      folders: [],
      tracks: [{ id: 't5', name: 'Docs', cwd: '/Users/demo/track' }],
    },
  ];
  for (const folder of ['/Users/demo/default', '/Users/demo/track']) {
    assert.deepEqual(await placeFor({ project: 'apart', folder }, createApp({ projectRows })), ['p5', null, folder]);
    assert.deepEqual(await placeFor({ folder }, createApp({ projectRows })), ['p5', null, folder], 'the same rule for a folder alone');
    const inside = createApp({ projectRows });
    inside.sessionFolders.add(`${folder}/src`);
    assert.equal(await inside.refused({ project: 'Apart', folder: `${folder}/src` }), `The folder ${folder}/src is not in Apart.`);
    assert.deepEqual(await placeFor({ folder: `${folder}/src` }, inside), [null, null, `${folder}/src`]);
  }
});

test("the caller's own folder is in its project, wherever it is, and in no other", async () => {
  const filed = () => {
    const app = createApp();
    app.open('filed', { projectPath: '/Users/demo/elsewhere' });
    app.row('filed', { projectId: 'p1', trackId: 't1' });
    return app;
  };
  const folder = '/Users/demo/elsewhere';
  assert.deepEqual(await placeFor({ folder }, filed(), 'filed'), ['p1', 't1', folder]);
  assert.deepEqual(await placeFor({ project: 'App', folder }, filed(), 'filed'), ['p1', null, folder]);
  assert.deepEqual(await placeFor({ track: 'Api', folder }, filed(), 'filed'), ['p1', 't2', folder]);
  assert.equal(await filed().refused({ project: 'other', folder }, 'filed'), 'The folder /Users/demo/elsewhere is not in other.');
  // The folder of another session is known, but it is not the caller's.
  assert.equal(await filed().refused({ project: 'App', folder }), 'The folder /Users/demo/elsewhere is not in App.');
  const nowhere = filed();
  nowhere.live.get('filed').projectPath = null;
  assert.equal(await nowhere.refused({ project: 'App', folder: '/Users/demo/third' }, 'filed'), 'The folder /Users/demo/third is not in App.');
  const inside = filed();
  inside.sessionFolders.add(`${folder}/src`);
  assert.equal(await inside.refused({ project: 'App', folder: `${folder}/src` }, 'filed'), 'The folder /Users/demo/elsewhere/src is not in App.');
});

/**
 * Start through the real launcher, with what open-terminal adds for a project
 * (launchContext) and the harness's real arguments: the list of those arguments.
 */
function useRealLaunch(app, harness) {
  const launched = [];
  const launcher = createSessionLauncher({
    openTerminal: async (sessionId, folder, isNew, options) => {
      const context = app.launchContext(options.projectId, folder);
      const addDirs = realProjects.mergeAddDirs(options.addDirs, context.addDirs);
      launched.push(harness.buildLaunchArgs({ sessionId, isNew, options: { ...options, addDirs } }));
      return { ok: true };
    },
    effectiveSettings: () => SETTINGS,
    sessionConfig,
    getCachedSession: () => null,
    activeSessions: new Map(),
  });
  app.launch = launcher.launch;
  return launched;
}

const STRICT = { codexSandbox: 'read-only', codexApproval: 'on-request', permissionMode: 'plan' };
const LESS_STRICT = { codexSandbox: 'workspace-write', codexApproval: 'never', permissionMode: 'acceptEdits' };

test("through the real launch code, a strict project's folders never come with a less strict folder", async () => {
  for (const [cli, harness] of Object.entries({ codex, claude })) {
    const app = createApp({ folders: { '/Users/demo/other-code': { ...STRICT, agentSessions: false }, '/Users/demo/app': LESS_STRICT } });
    const launched = useRealLaunch(app, harness);
    const start = (args) => app.call('lead', 'start_session', { prompt: 'Do the work', cli, ...args });
    assert.deepEqual(await start({ project: 'Other' }), { ok: false, error: TURNED_OFF });
    const result = await start({ project: 'Other', folder: '/Users/demo/app' });
    assert.deepEqual(launched, [], cli);
    assert.deepEqual(result, { ok: false, error: 'The folder /Users/demo/app is not in other.' });
    assert.deepEqual(app.saved, []);
  }
});

test("through the real launch code, nor do those of the caller's own project, with a track", async () => {
  for (const [cli, harness] of Object.entries({ codex, claude })) {
    const app = createApp({ folders: { '/Users/demo/app': STRICT, '/Users/demo/app-api': STRICT, '/Users/demo/third': LESS_STRICT } });
    const launched = useRealLaunch(app, harness);
    const start = (args) => app.call('lead', 'start_session', { prompt: 'Do the work', cli, ...args });
    const result = await start({ track: 'Api', folder: '/Users/demo/third' });
    assert.deepEqual(launched, [], cli);
    assert.deepEqual(result, { ok: false, error: 'The folder /Users/demo/third is not in App.' });
    assert.deepEqual(app.saved, []);

    // The same code does start one in a folder of the project, with the project's others.
    assert.equal((await start({ track: 'Api', folder: '/Users/demo/shared' })).ok, true);
    assert.equal(launched.length, 1);
    assert.ok(launched[0].includes('/Users/demo/app-api'));
  }
});

test("a folder alone keeps the caller's project and track if it belongs to them", async () => {
  assert.deepEqual(await placeFor({ folder: '/Users/demo/app-api' }), ['p1', 't1', '/Users/demo/app-api']);
  assert.deepEqual(await placeFor({ folder: '/Users/demo/shared' }), ['p1', 't1', '/Users/demo/shared'], 'also when others have it');
  const app = createApp();
  app.sessionFolders.add('/Users/demo/app/packages/ui');
  assert.deepEqual(await placeFor({ folder: '/Users/demo/app/packages/ui' }, app), ['p1', 't1', '/Users/demo/app/packages/ui']);
});

test('a folder alone uses the only other project it belongs to, without a track', async () => {
  assert.deepEqual(await placeFor({ folder: '/Users/demo/other-wt' }), ['p2', null, '/Users/demo/other-wt']);
  assert.deepEqual(await placeFor({ folder: '/Users/demo/third' }), ['p3', null, '/Users/demo/third'], 'an archived project does not count');
  const app = createApp();
  app.open('loose', { projectPath: '/Users/demo/other-wt' });
  assert.deepEqual(await placeFor({ folder: '/Users/demo/other-wt' }, app, 'loose'), ['p2', null, '/Users/demo/other-wt']);
});

test('a folder alone that belongs to no project, or to several, uses none', async () => {
  assert.deepEqual(await placeFor({ folder: '/Users/demo/common' }), [null, null, '/Users/demo/common']);
  const app = createApp();
  app.sessionFolders.add('/Users/demo/app-two');
  assert.deepEqual(await placeFor({ folder: '/Users/demo/app-two' }, app), [null, null, '/Users/demo/app-two'], "its name starts like another folder's");
});

test('a folder is known when a project has it, a session ran there or one is open there', async () => {
  const app = createApp();
  assert.equal((await placeFor({ folder: '/Users/demo/finished' }, app))[2], '/Users/demo/finished', "an archived project's too");
  app.open('other', { projectPath: '/Users/demo/open-now' });
  assert.equal((await placeFor({ folder: '/Users/demo/open-now' }, app))[2], '/Users/demo/open-now');
  app.open('shell', { type: 'terminal', projectPath: '/Users/demo/shell' });
  assert.equal((await app.call('lead', 'start_session', { prompt: 'x', folder: '/Users/demo/shell' })).error, 'Axiboard does not know the folder /Users/demo/shell.');
});

test('every folder list_projects shows is known', async () => {
  const projectRows = [
    ...PROJECTS,
    {
      id: 'p5',
      name: 'Deep',
      root: '/Users/demo/deep',
      status: 'active',
      defaultCwd: '/Users/demo/deep/code',
      folders: [],
      tracks: [{ id: 't5', name: 'Docs', cwd: '/Users/demo/deep/docs' }],
    },
  ];
  const app = createApp({ projectRows, settings: { agentSessionsMaxChildren: 20, agentSessionsMaxRunning: 50 } });
  const { value } = await app.call('lead', 'list_projects');
  const shown = value.flatMap((p) => [p.root, p.defaultFolder, ...p.folders.map((f) => f.path), ...p.tracks.map((t) => t.folder)]);
  for (const folder of new Set(shown)) assert.equal((await app.start({ folder })).folder, folder);
});

test('an unknown folder is refused', async () => {
  const app = createApp();
  assert.equal(await app.refused({ folder: '/Users/demo/elsewhere' }), 'Axiboard does not know the folder /Users/demo/elsewhere.');
  assert.equal(await app.refused({ project: 'other', folder: '/Users/demo/elsewhere' }), 'Axiboard does not know the folder /Users/demo/elsewhere.');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- the path of a made-up folder that must be refused, not a secret
  assert.equal(await app.refused({ folder: '/Users/demo/app/secret' }), 'Axiboard does not know the folder /Users/demo/app/secret.');
  assert.equal(await app.refused({ folder: 'app' }), '"folder" must be an absolute path.');
  assert.equal(await app.refused({ folder: '' }), '"folder" must be an absolute path.');
});

test('however it is written, a folder is the one Axiboard knows, with its settings', async () => {
  for (const folder of ['/Users/demo/app-api/', '/Users/demo/app/../app-api', '/Users/demo/./app-api']) {
    const strict = createApp({ folders: { '/Users/demo/app-api': { permissionMode: 'plan' } } });
    assert.equal((await placeFor({ folder }, strict))[2], '/Users/demo/app-api');
    assert.equal(strict.launches[0].spec.options.permissionMode, 'plan');
    assert.equal(await createApp({ folders: { '/Users/demo/app-api': { agentSessions: false } } }).refused({ folder }), TURNED_OFF);
  }
});
