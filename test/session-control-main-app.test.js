// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The core of the tools as main.js connects it, over the real database.
const { test } = require('./helpers/session-control-main-app');
const { spawnWholeApp } = require('./helpers/session-control-main-world');
const assert = require('node:assert/strict');

/** Run `body` with the whole app under Electron, and check that it ran to the end. */
function onWholeApp(body) {
  const result = spawnWholeApp(body);
  assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
  assert.match(result.stdout, /finished$/, 'it ran to the end');
}

test("the core gets the app's own functions", () => {
  onWholeApp(`
    assert.deepEqual(Object.keys(deps).sort(), ['agentState', 'agents', 'app', 'beginWait', 'carryClaudeAnswers', 'createWorktree', 'db', 'hasTools', 'isCliEnabled', 'launcher',
      'liveState', 'liveStates', 'log', 'newId', 'notify', 'plans', 'projects', 'readTail', 'settingsFor', 'squads', 'stopEnded', 'stopSession', 'usage', 'wake']);
    // read_plan and update_plan: projects.js's plan tools.
    assert.deepEqual(Object.keys(deps.plans).sort(), ['applyOps', 'read']);
    assert.equal(deps.launcher, app.read('sessionLauncher'));
    // Claude Code's answer about external CLAUDE.md imports, in the temporary home's config (claude-trust.js).
    const claudeConfig = path.join(require('node:os').homedir(), '.claude.json');
    await deps.carryClaudeAnswers(folders.app, folders.other);
    assert.equal(fs.existsSync(claudeConfig), false, 'without a config there is nothing to change');
    fs.writeFileSync(claudeConfig, JSON.stringify({ projects: { [folders.app]: { hasClaudeMdExternalIncludesApproved: true, hasClaudeMdExternalIncludesWarningShown: true } } }));
    await deps.carryClaudeAnswers(folders.app, folders.other);
    assert.equal(JSON.parse(fs.readFileSync(claudeConfig, 'utf8')).projects[folders.other].hasClaudeMdExternalIncludesApproved, true);
    fs.rmSync(claudeConfig);
    // The Worktrees tab's own: the new folder is attached and trusted as one the user makes there.
    const spec = { repoPath: folders.app, mode: 'new', branch: 'feat/x', attach: true };
    assert.deepEqual(plain(await deps.createWorktree('p1', spec)), { error: 'This app makes no worktrees.', args: ['p1', spec] });
    /* The notification centre (app/session-alert-wiring.ts). */ assert.deepEqual(plain(deps.notify('s1', { kind: 'agent', title: 'Tests pass', body: '' })), { sent: ['s1', { kind: 'agent', title: 'Tests pass', body: '' }] }); /* Send, for the agents. */ assert.deepEqual(deps.app.devices.targets(), ['devices of Send']);
    assert.equal(deps.squads, app.read('sessionTools.squads'));
    // The squads' files are in the data folder.
    const { file } = deps.squads.post({ squadId: 'sq', from: 'lead', to: 'owner', subject: 'S', body: 'B' });
    assert.equal(file, path.join(db.DATA_DIR, 'squads', 'sq', 'messages', '0001-lead-to-owner.md'));
    assert.equal(deps.db, db);
    assert.equal(deps.log, app.log);
    assert.deepEqual(plain(deps.settingsFor(folders.app)), plain(app.context.effectiveSettings(folders.app)));
    assert.deepEqual(Object.keys(deps.projects).sort(), ['createSchedule', 'hasSessions', 'isInside', 'listProjectFolders', 'listProjectSessions',
      'listProjects', 'listSchedules', 'listTracks', 'resolveScheduleContext']);
    for (const name of ['listProjects', 'listProjectFolders', 'listTracks']) assert.deepEqual(plain(deps.projects[name]('p1')), plain(db[name]('p1')), name);
    for (const name of ['resolveScheduleContext', 'isInside']) assert.equal(deps.projects[name], app.projects[name], name); assert.deepEqual([deps.projects.listSchedules(), deps.projects.createSchedule({})], [[], { error: 'Give the task a name' }], 'the schedules are the real ones');

    const ids = [deps.newId(), deps.newId()];
    for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.notEqual(ids[0], ids[1]);

    // The settings are read each time.
    const settings = deps.settingsFor(folders.app);
    assert.deepEqual([settings.agentSessions, settings.agentSessionsMaxChildren, settings.agentSessionsMaxDepth, settings.agentSessionsMaxRunning],
      [true, 6, 2, 10]);
    db.setSetting('project:' + folders.app, { agentSessions: false, agentSessionsMaxDepth: 4 });
    assert.deepEqual([deps.settingsFor(folders.app).agentSessions, deps.settingsFor(folders.app).agentSessionsMaxDepth], [false, 4]);
    assert.equal(deps.settingsFor(folders.other).agentSessions, true);
    const enabled = () => ['claude', 'codex', 'opencode'].map(deps.isCliEnabled);
    assert.deepEqual(enabled(), [true, true, true]);
    db.setSetting('global', { disabledHarnesses: ['codex', 'opencode'] });
    assert.deepEqual(enabled(), [true, false, false]);
    db.setSetting('global', { disabledHarnesses: ['claude'] });
    assert.deepEqual(enabled(), [false, true, true]);
    assert.deepEqual(app.errors, []);
  `);
});

test('the core sees the live sessions as session-states.js shows them, by their current id only', () => {
  onWholeApp(`
    assert.deepEqual([plain(deps.liveStates()), deps.liveState('s1')], [[], null]);
    await app.open('s1', folders.app, { projectId: 'p1', trackId: 't1' });
    await app.open('temporary', folders.other, { runtime: 'codex' });
    await app.open('terminal', folders.loose, { type: 'terminal' });
    app.work('s1');
    assert.deepEqual(plain(deps.liveStates()), plain(app.sessionStates()));
    const { startedAt, ...state } = deps.liveState('s1');
    assert.ok(startedAt > 0);
    assert.deepEqual(plain(state), { sessionId: 's1', type: 'cli', runtime: 'claude', projectPath: folders.app, projectId: 'p1', trackId: 't1',
      busy: true, subagents: false, attention: false, exited: false, starting: false });
    assert.deepEqual([deps.liveState('temporary').runtime, deps.liveState('temporary').starting, deps.liveState('terminal').type], ['codex', true, 'terminal']);
    // The real id is known and the session is still under the temporary one.
    app.activeSessions.get('temporary').realSessionId = 'real';
    assert.equal(deps.liveState('temporary'), null);
    assert.equal(deps.liveState('real').runtime, 'codex');
    assert.equal(deps.liveState('nobody'), null);
    assert.deepEqual(app.errors, []);
  `);
});

test('the core lists the sessions of a project, its tracks too, and knows which folders have sessions', () => {
  onWholeApp(`
    app.index('in-root', folders.app, null);
    app.index('in-track', folders['app-api'], null);
    db.setSessionAssignment('in-track', 'p1', 't1');
    for (const [id, folder] of [['archived', folders.loose], ['archived-in-root', folders.app]]) {
      app.index(id, folder, null);
      db.setArchived(id, 1);
    }
    app.index('elsewhere', folders.other, null);
    await app.open('running', folders.app, { projectId: 'p1' });
    await app.open('terminal', path.join(folders.app, '..', 'app-api'), { type: 'terminal', projectId: 'p1' });

    const { listProjectSessions, hasSessions } = deps.projects;
    const rows = listProjectSessions('p1');
    assert.ok(Array.isArray(rows));
    const node = app.projects.buildProjectTree(false).projects.find(project => project.id === 'p1');
    assert.deepEqual(plain(rows), plain([...node.sessions, ...node.tracks.flatMap(track => track.sessions)]));
    const row = rows.find(one => one.sessionId === 'in-track');
    assert.deepEqual([row.runtime, row.projectPath, row.projectId, row.trackId, row.archived], ['claude', folders['app-api'], 'p1', 't1', 0]);
    assert.ok(rows.some(one => one.sessionId === 'in-root') && rows.some(one => one.sessionId === 'running'));
    assert.equal(rows.some(one => one.sessionId === 'archived-in-root'), false);
    assert.deepEqual(plain(listProjectSessions('p2').map(one => one.sessionId)), ['elsewhere']);
    assert.deepEqual(plain(listProjectSessions('nobody')), []);

    assert.equal(hasSessions(folders.app), true);
    assert.equal(hasSessions(folders.loose), true, 'an archived one counts');
    for (const folder of [folders.app + '/', path.dirname(folders.app), path.join(folders.app, 'src'), '']) assert.equal(hasSessions(folder), false, folder);
    db.setSetting('global', { hiddenProjects: [folders.loose] });
    assert.equal(hasSessions(folders.loose), false, 'a folder that the user hid does not');
    // A folder where only a terminal is open has none.
    db.deleteCachedSession('elsewhere');
    await app.open('only-terminal', folders.other, { type: 'terminal' });
    assert.equal(hasSessions(folders.other), false);
    assert.deepEqual(app.errors, []);
  `);
});

test('the core reads the last messages of a session, and what it cannot read is thrown', () => {
  onWholeApp(`
    assert.deepEqual(plain(await deps.readTail('no row', 5)), { messages: [] });
    app.index('s1', folders.app, [['user', 'One'], ['assistant', [{ type: 'text', text: 'Two' }]], ['user', 'Three']]);
    assert.deepEqual(plain(await deps.readTail('s1', 2)), { messages: [{ role: 'assistant', text: 'Two' }, { role: 'user', text: 'Three' }] });
    assert.equal((await deps.readTail('s1', 50)).messages.length, 3);

    // Codex's records are its own: the session's own CLI reads them.
    const codexFile = path.join(folders.loose, 'rollout.jsonl');
    const message = (role, type, text) => JSON.stringify({
      timestamp: '2025-01-01T00:00:00.000Z', type: 'response_item', payload: { type: 'message', role, content: [{ type, text }] },
    }) + '\\n';
    fs.writeFileSync(codexFile, message('user', 'input_text', 'Hello Codex') + message('assistant', 'output_text', 'Hello'));
    app.index('cx', folders.loose, null, { runtime: 'codex', sessionFile: codexFile });
    assert.deepEqual(plain(await deps.readTail('cx', 5)),
      { messages: [{ role: 'user', text: 'Hello Codex' }, { role: 'assistant', text: 'Hello' }] });

    // The row is there, and its file is not.
    app.index('gone', folders.app, null);
    await assert.rejects(deps.readTail('gone', 5), { code: 'ENOENT' });
    assert.deepEqual(app.errors, []);
  `);
});

test('the core stops a session as the window does', () => {
  onWholeApp(`
    await app.open('s1');
    const session = app.activeSessions.get('s1');
    const stopping = deps.stopSession('s1');
    assert.equal(typeof stopping.then, 'function');
    assert.deepEqual(plain(await stopping), { ok: true });
    assert.deepEqual([session.pty.kills, session.stopRequested], [1, true]);
    session.pty.exit();
    assert.deepEqual(plain(await deps.stopSession('s1')), { ok: false, error: 'not running' });
    assert.deepEqual(plain(await deps.stopSession('nobody')), { ok: false, error: 'not running' });
    assert.deepEqual(app.errors, []);
  `);
});

test("a squad's wake is typed into an idle Claude session, sent to OpenCode through its service, and only to a session with the tools", () => {
  onWholeApp(`
    const LINE = 'axiboard: message 0001 from lead. Run the read_messages tool.';
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    // A start as the window makes it: no token but the one the launch gives.
    const start = async (id, folder, options = {}) => {
      const result = await app.read("getHandler('open-terminal')").fn({ sender: null }, id, folder, true, { mcpEmulation: false, unattended: true, ...options });
      assert.equal(result.ok, true, result.error);
      return app.activeSessions.get(id);
    };
    /** What the app types into a session's terminal, apart from what the terminal shows. */
    const typedInto = (session) => {
      const show = session.pty.write;
      const typed = [];
      session.pty.write = (data) => { typed.push(data); };
      return { show, typed };
    };
    try {
      await start('before', folders.app);
      assert.equal(deps.hasTools('before'), false, 'started before the server ran: no tools');
      await app.start();
      await start('s1', folders.app);
      await start('cx', folders.other, { runtime: 'codex' });
      await start('terminal', folders.loose, { type: 'terminal' });
      assert.deepEqual(['s1', 'cx', 'terminal', 'nobody'].map(deps.hasTools), [true, true, false, false]);
      db.setSetting('project:' + folders.app, { agentSessions: false });
      assert.equal(deps.hasTools('s1'), false, 'turned off for its folder');
      db.setSetting('project:' + folders.app, { agentSessions: true });

      const claude = typedInto(app.activeSessions.get('s1'));
      claude.show('\\x1b]0;⠂ Working\\x07');
      deps.wake('s1', LINE);
      await sleep(1700);
      assert.deepEqual(claude.typed, [], 'it works');
      claude.show('\\x1b]0;✳ Done\\x07');
      await sleep(1000);
      assert.deepEqual(claude.typed, []);
      await sleep(800);
      assert.deepEqual(claude.typed, [LINE, '\\r']);
      claude.show('\\x1b]0;⠂ Working\\x07');

      // OpenCode: through opencode-tools.js, by the id the app has for it, never typed.
      const tools = app.read('opencodeTools');
      const asked = [];
      tools.hasTools = (id) => { asked.push(['hasTools', id]); return true; };
      tools.state = (id) => { asked.push(['state', id]); return Promise.resolve('idle'); };
      tools.prompt = (id, line, messageId) => { asked.push(['prompt', id, line, messageId]); return Promise.resolve('sent'); };
      const opencode = typedInto(await start('oc', folders.app, { runtime: 'opencode' }));
      assert.equal(deps.hasTools('oc'), true);
      deps.wake('oc', LINE);
      await sleep(1700);
      assert.deepEqual(asked.slice(0, 2), [['hasTools', 'oc'], ['state', 'oc']]);
      assert.deepEqual(asked[2].slice(0, 3), ['prompt', 'oc', LINE]);
      assert.match(asked[2][3], /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/);
      assert.deepEqual(opencode.typed, []);
      assert.deepEqual(app.errors, []);
    } finally {
      for (const session of app.activeSessions.values()) if (!session.exited) session.pty.exit();
    }
  `);
});
