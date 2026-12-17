// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's wiring of Axiboard's tools for sessions: what the control core and
// the squads ask of main, the MCP server's start on a port it remembers, and the
// token and config a session gets and loses. Run by test/main-process-control.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = require('./boot');

const db = () => require(h.src('db.ts'));
const state = { rows: new Map(), tree: { projects: [] }, projectsList: [] };
const stubs = {
  'db.getCachedSessionInfo': (id) => state.rows.get(id) ?? h.real('db').getCachedSessionInfo(id),
  'projects.buildProjectTree': () => state.tree,
  'session-cache.buildProjectsFromCache': () => state.projectsList,
  // The transcript worker is not started: what it would read at the end of the transcript is `state.entries`.
  'transcript-reads.createTranscriptReads': () => ({ lastMessages: async (row, count, fold) => fold(state.entries || [], count) }),
};
const fresh = (extra = {}, more = {}) => h.bootMain({ before: () => db().setSetting('global', {}), stubs: { ...stubs, ...extra }, ...more });
const sessionsOf = (ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const control = (ctx) => ctx.first('createSessionControl').args[0];

test('the control core reads the sessions of a project, its tracks too, and whether a folder has any', async () => {
  const ctx = await fresh();
  const { projects } = control(ctx);
  state.tree = { projects: [{ id: 'p1', sessions: [{ id: 'a' }], tracks: [{ sessions: [{ id: 'b' }] }, { sessions: [] }] }, { id: 'p2', sessions: [], tracks: [] }] };
  assert.deepEqual(projects.listProjectSessions('p1').map((s) => s.id), ['a', 'b']);
  assert.deepEqual(projects.listProjectSessions('p2'), []);
  assert.deepEqual(projects.listProjectSessions('missing'), []);
  state.projectsList = [
    { projectPath: '/with', sessions: [{ type: 'terminal' }, { type: 'cli' }] },
    { projectPath: '/terminals', sessions: [{ type: 'terminal' }] },
  ];
  assert.equal(projects.hasSessions('/with'), true);
  assert.equal(projects.hasSessions('/terminals'), false);
  assert.equal(projects.hasSessions('/nowhere'), false);
});

test('what the tools read of the app is what its window shows, asked of the same handlers', async () => {
  const ctx = await fresh();
  const { app } = control(ctx);
  assert.deepEqual([app.unread(), app.alerts(), app.runningTasks(), app.notifications(), app.schedules()], [[], [], [], [], []]);
  const { createSchedule, deleteSchedule } = require(h.src('projects.ts'));
  const { schedule: { id } } = createSchedule({ name: 'Nightly', cwd: __dirname, prompt: 'Check it', every: 'day', enabled: false });
  assert.deepEqual(app.schedules().map(({ name, paused }) => [name, paused]), [['Nightly', 'off']], 'and why it does not run');
  deleteSchedule(id);
  assert.deepEqual(app.findText({ query: 'nothing here', limit: 5 }), []);
  assert.deepEqual(app.findText({ query: 'nor here', limit: 5 }), []);
  assert.ok(Math.abs(app.now() - Date.now()) < 5000);
  // The window in front is asked of its page, which does not answer here: after its second, nothing is in front.
  const place = app.place();
  await ctx.fire(1000);
  assert.equal(await place, null);
  const harnesses = await app.ask('get-harnesses');
  assert.ok(harnesses.some(({ id }) => id === 'claude'));
});

test('what the user has in front is asked of the main window, and a window that does not answer has nothing', async () => {
  const ctx = await fresh();
  const { app } = control(ctx);
  const { webContents } = ctx.windows.find((win) => win.loaded.some((file) => String(file).endsWith('index.html')));
  const asked = () => webContents.sent.filter(([channel]) => channel === 'place-folder-asked').map(([, id]) => id);
  const place = app.place();
  ctx.handler('answer-place-folder').fn({ sender: webContents }, asked().at(-1), '/p', { view: 'settings' });
  assert.deepEqual(await place, { view: 'settings' });
  const unanswered = app.place();
  assert.equal(asked().length, 2);
  await ctx.fire(1000);
  assert.equal(await unanswered, null);
});

test('the last messages of a session are read from its transcript, none before it has one', async () => {
  const ctx = await fresh();
  const { readTail } = control(ctx);
  assert.deepEqual(await readTail('unknown', 5), { messages: [] });
  state.rows.set('r1', { sessionId: 'r1', folder: '-r1', runtime: 'claude' });
  state.entries = [{ type: 'user', uuid: 'u1', message: { role: 'user', content: 'hello there' } }];
  const answer = await readTail('r1', 5);
  assert.deepEqual(answer.messages.map((m) => [m.role, m.text]), [['user', 'hello there']]);
  state.rows.delete('r1');
});

test('a live session is shown to the control core with what it can do now', async () => {
  const ctx = await fresh();
  const core = control(ctx);
  const sessions = sessionsOf(ctx);
  sessions.set('cli-1', { realSessionId: 'real-1', runtime: 'claude', projectPath: '/p', _cliBusy: true, _subagentsBusy: true, pty: {} });
  sessions.set('term', { isPlainTerminal: true, pty: {} });
  sessions.set('gone', { realSessionId: 'g', runtime: 'claude', exited: true, pty: {} });
  assert.deepEqual(core.liveStates().map((s) => s.sessionId).sort(), ['g', 'real-1', 'term']);
  assert.equal(core.liveState('real-1').busy, true);
  assert.equal(core.liveState('absent'), null);
  assert.equal(core.hasTools('absent'), false);
  assert.equal(core.hasTools('term'), false);
  assert.equal(core.hasTools('g'), false);
  assert.equal(core.hasTools('real-1'), false);
  db().setControlTokenHash('real-1', 'a'.repeat(64));
  assert.equal(core.hasTools('real-1'), true);
  db().setSetting('global', { agentSessions: false });
  assert.equal(core.hasTools('real-1'), false);
  db().setSetting('global', {});
  sessions.set('oc', { realSessionId: 'oc-1', runtime: 'opencode', projectPath: '/p', pty: {} });
  assert.equal(core.hasTools('oc-1'), false);
  ctx.fakes.opencode.has = true;
  assert.equal(core.hasTools('oc-1'), true);
  sessions.clear();
});

test('the squad delivery asks main whether a session can take a line and how to reach it', async () => {
  const ctx = await fresh();
  const delivery = ctx.first('createSquadDelivery').args[0];
  const sessions = sessionsOf(ctx);
  sessions.set('c1', { realSessionId: 'cli-id', runtime: 'claude', _cliBusy: true, _needsAttention: true, pty: {} });
  sessions.set('o1', { realSessionId: 'oc-id', runtime: 'opencode', _subagentsBusy: true, pty: {} });
  sessions.set('t1', { isPlainTerminal: true, pty: {} });
  sessions.set('x1', { realSessionId: 'dead', runtime: 'claude', exited: true, pty: {} });
  assert.deepEqual(delivery.stateOf('cli-id'), { live: true, busy: true, attention: true, exited: false, channel: 'terminal' });
  assert.deepEqual(delivery.stateOf('oc-id'), { live: true, busy: true, attention: false, exited: false, channel: 'api' });
  assert.deepEqual(delivery.stateOf('t1'), { live: false });
  assert.deepEqual(delivery.stateOf('dead'), { live: false });
  assert.deepEqual(delivery.stateOf('nobody'), { live: false });
  const typed = [];
  sessions.set('typed', { realSessionId: 'to-type', runtime: 'claude', pty: { write: (data) => typed.push(data) } });
  delivery.write('to-type', 'read your messages\r');
  assert.deepEqual(typed, ['read your messages\r']);
  ctx.fakes.opencode.states.set('oc-idle', 'idle');
  ctx.fakes.opencode.states.set('oc-busy', 'busy');
  assert.equal(await delivery.confirmIdle('oc-idle'), true);
  assert.equal(await delivery.confirmIdle('oc-busy'), false);
  await delivery.sendPrompt('oc-idle', 'line', 'msg-1');
  await delivery.findPrompt('oc-idle', 'msg-1');
  assert.deepEqual(ctx.fakes.opencode.calls.filter(([name]) => name === 'prompt' || name === 'findPrompt'), [['prompt', 'oc-idle', 'line', 'msg-1'], ['findPrompt', 'oc-idle', 'msg-1']]);
  assert.match(delivery.newMessageId(), /^msg_/);
  sessions.clear();
});

test('a session id change and the events that can free a session wake the squad delivery', async () => {
  const ctx = await fresh();
  const wake = ctx.first('createSquadDelivery').result;
  const seen = [];
  wake.rekey = (from, to) => seen.push(['rekey', from, to]);
  wake.onStateChange = (id) => seen.push(['change', id]);
  const { emit } = require(h.src('broadcast.ts'));
  emit('session-detected', 'old', 'new');
  emit('session-forked', 'parent', 'child');
  emit('cli-busy-state', 'busy-id', true);
  emit('process-exited', 'exit-id');
  emit('terminal-notification', 'note-id');
  emit('cli-subagent-state', 'sub-id', false);
  emit('unrelated', 'x');
  emit('session-detected');
  assert.deepEqual(seen.slice(0, 8), [
    ['rekey', 'old', 'new'], ['change', 'new'], ['rekey', 'parent', 'child'], ['change', 'child'],
    ['change', 'busy-id'], ['change', 'exit-id'], ['change', 'note-id'], ['change', 'sub-id'],
  ]);
});

test('a worktree an agent asks for is made through the project, and an unknown project is an error', async () => {
  const ctx = await fresh();
  const core = control(ctx);
  await assert.rejects(core.createWorktree('no-such-project', { branch: 'x' }), /Project not found/);
  await assert.rejects(core.createWorktree('no-such-project', null), /Project not found/);
  assert.match(core.newId(), /^[0-9a-f-]{36}$/);
  const stopped = await core.stopSession('no-such-session');
  assert.ok(stopped && typeof stopped === 'object');
  ctx.fakes.opencode.calls.length = 0;
  await core.agentState('oc-1');
  await core.stopEnded('oc-1', '/folder');
  assert.deepEqual(ctx.fakes.opencode.calls.map(([name]) => name), ['state', 'stopEnded']);
  assert.deepEqual(core.settingsFor('/p'), ctx.first('register', 'ipc/settings').args[1].effectiveSettings('/p'));
});

test('the answer Claude Code keeps about CLAUDE.md imports follows a session to its new folder', async () => {
  const calls = [];
  const answers = [{ error: 'cannot read' }, { keys: ['/to'] }, { keys: [] }];
  const ctx = await fresh({ 'claude-trust.copyIncludesDecision': async (from, to, options) => { calls.push([from, to, options.file]); return answers[calls.length - 1]; } });
  const { carryClaudeAnswers } = control(ctx);
  await carryClaudeAnswers('/from', '/to');
  await carryClaudeAnswers('/from', '/to');
  await carryClaudeAnswers('/from', '/to');
  assert.equal(calls.length, 3);
  assert.equal(calls[0][2], path.join(require('os').homedir(), '.claude.json'));
  const messages = ctx.logCalls.map(([level, text]) => `${level}:${text}`);
  assert.deepEqual(messages.filter((m) => m.includes('CLAUDE.md imports')), [
    "warn:[trust] could not carry Claude Code's answer about CLAUDE.md imports: cannot read",
    "info:[trust] Claude Code's answer about CLAUDE.md imports now also applies to /to",
  ]);
});

test('the MCP server starts on the port it had, and a new port makes the old tokens useless', async () => {
  const cleared = [];
  const ctx = await fresh({ 'db.clearControlTokenHashes': () => { cleared.push(true); } }, {
    before: (c) => { db().setSetting('global', {}); db().setSetting('agentSessions:port', 4999); c.fakes.control.port = 4999; },
  });
  await ctx.flush();
  await ctx.until(() => ctx.fakes.control.starts.length === 1, 'the control server start');
  assert.deepEqual(ctx.fakes.control.starts, [4999]);
  assert.equal(db().getSetting('agentSessions:port'), 4999);
  assert.deepEqual(cleared, []);
  const moved = await fresh({ 'db.clearControlTokenHashes': () => { cleared.push(true); } }, {
    before: (c) => { db().setSetting('global', {}); db().setSetting('agentSessions:port', 4999); c.fakes.control.forcePort = 5100; },
  });
  await moved.until(() => moved.fakes.control.starts.length === 1, 'the control server start');
  await moved.until(() => db().getSetting('agentSessions:port') === 5100, 'the new port');
  assert.deepEqual(cleared, [true]);
  const first = await fresh({}, { before: () => { db().setSetting('global', {}); db().deleteSetting('agentSessions:port'); } });
  await first.until(() => first.fakes.control.starts.length === 1, 'the control server start');
  assert.deepEqual(first.fakes.control.starts, [0]);
  assert.equal(db().getSetting('agentSessions:port'), 4310);
  const junk = await fresh({}, { before: () => { db().setSetting('global', {}); db().setSetting('agentSessions:port', 99999); } });
  await junk.until(() => junk.fakes.control.starts.length === 1, 'the control server start');
  assert.deepEqual(junk.fakes.control.starts, [0]);
});

test('a server that cannot start is logged, and one that is stopped at once is not left running', async () => {
  const failing = await fresh({}, { before: (c) => { db().setSetting('global', {}); c.fakes.control.startError = new Error('port busy'); } });
  await failing.until(() => failing.logCalls.some(([, text]) => /MCP server could not start/.test(text)), 'the start error');
  await failing.until(() => failing.fakes.control.stops === 1, 'the stop');
  for (const outcome of ['fails', 'starts']) {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const quitting = await fresh({}, { before: (c) => {
      db().setSetting('global', {});
      db().deleteSetting('agentSessions:port');
      Object.assign(c.fakes.control, { gate, startError: outcome === 'fails' ? new Error('late') : null });
    } });
    await quitting.until(() => quitting.fakes.control.starts.length === 1, 'the start in progress');
    quitting.electron.app.emit('before-quit', { preventDefault() {} });
    assert.equal(quitting.fakes.control.stops, 1);
    release();
    await quitting.until(() => quitting.fakes.control.stops === 2, 'the second stop');
    assert.ok(!quitting.logCalls.some(([, text]) => /MCP server could not start/.test(text)));
    assert.equal(db().getSetting('agentSessions:port') ?? null, null);
  }
});

test('the sessions that ended while the app was closed lose their MCP files at the start', async () => {
  const removed = [];
  const ctx = await fresh({ 'session-mcp-config.removeSessionMcpFiles': (dir, ids) => { removed.push([dir, ids]); } }, {
    before: (c) => { db().setSetting('global', {}); c.fakes.hc.found = { path: '/opt/hc', version: '1', source: 'path' }; c.fakes.hc.mayBe = [{ labels: { launchId: 'launch-1', sid: 'kept-1' } }]; },
  });
  await ctx.until(() => removed.length === 1, 'the cleaning');
  assert.equal(removed[0][0], path.join(ctx.electron.app.getPath('userData'), 'session-mcp'));
  assert.deepEqual(removed[0][1], ['launch-1', 'kept-1']);
  const broken = await fresh({ 'session-mcp-config.removeSessionMcpFiles': () => { throw new Error('locked'); } }, {
    before: (c) => { db().setSetting('global', {}); c.fakes.hc.found = { path: '/opt/hc', version: '1', source: 'path' }; },
  });
  await broken.until(() => broken.logCalls.some(([, text]) => /could not remove the files of ended sessions/.test(text)), 'the error');
});

test('a session gets a token and a config of its own, and loses them when it ends', async () => {
  const ctx = await fresh();
  await ctx.until(() => ctx.fakes.control.starts.length === 1, 'the control server');
  const { giveTools, endTools, CLIS_WITH_TOOLS } = ctx.first('register', 'app/open-terminal').args[1]();
  assert.deepEqual([...CLIS_WITH_TOOLS].sort(), ['claude', 'codex']);
  assert.equal(giveTools('s-none', { harnessId: 'opencode', projectPath: '/p' }), null);
  db().setSetting('global', { agentSessions: false });
  assert.equal(giveTools('s-off', { harnessId: 'claude', projectPath: '/p' }), null);
  db().setSetting('global', {});
  const claude = giveTools('s-claude', { harnessId: 'claude', projectPath: '/p' });
  assert.equal(claude.proxyBypass, '127.0.0.1:4310');
  assert.ok(claude.tools.launchId);
  assert.equal(claude.tools.tokenHash, db().getMeta('s-claude').controlTokenHash);
  assert.ok(fs.existsSync(claude.options.mcpConfig));
  const codex = giveTools('s-codex', { harnessId: 'codex', projectPath: '/p' });
  assert.equal(codex.proxyBypass, '127.0.0.1');
  assert.equal(codex.tools.launchId, null);
  assert.equal(Object.values(codex.env)[0], codex.token);
  endTools(null);
  endTools(claude.tools);
  assert.equal(fs.existsSync(claude.options.mcpConfig), false);
  assert.equal(db().sessionIdForTokenHash(claude.tools.tokenHash), null);
  endTools({ launchId: null, tokenHash: codex.tools.tokenHash });
  assert.equal(db().sessionIdForTokenHash(codex.tools.tokenHash), null);
  ctx.fakes.control.urlValue = '';
  assert.equal(giveTools('s-nourl', { harnessId: 'claude', projectPath: '/p' }), null);
  ctx.fakes.control.urlValue = 'http://127.0.0.1:4310/mcp';
});

test('a session that cannot be given its tools starts without them and its token is undone', async () => {
  const ctx = await fresh({ 'session-mcp-config.sessionMcpOptions': () => { throw new Error('disk full TOKEN'); } });
  await ctx.until(() => ctx.fakes.control.starts.length === 1, 'the control server');
  const { giveTools } = ctx.first('register', 'app/open-terminal').args[1]();
  assert.equal(giveTools('s-broken', { harnessId: 'codex', projectPath: '/p' }), null);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'error' && text.startsWith('[session-control] s-broken starts without Axiboard')));
  assert.equal(db().getMeta('s-broken').controlTokenHash, null);
  ctx.stubs['db.setControlTokenHash'] = () => { throw new Error('db closed'); };
  assert.equal(giveTools('s-broken-2', { harnessId: 'codex', projectPath: '/p' }), null);
  assert.ok(ctx.logCalls.some(([, text]) => text === '[session-control] could not undo the token of s-broken-2'));
});

test('ending the tools never throws, and says nothing while the app quits', async () => {
  const ctx = await fresh({ 'db.clearControlTokenHash': () => { throw new Error('closed'); }, 'session-mcp-config.removeLaunchFiles': () => { throw new Error('locked'); } });
  const { endTools } = ctx.first('register', 'app/open-terminal').args[1]();
  endTools({ launchId: 'launch-1', tokenHash: 'h' });
  assert.equal(ctx.logCalls.filter(([level, text]) => level === 'error' && /could not remove a session's token or file/.test(text)).length, 2);
  ctx.logCalls.length = 0;
  ctx.electron.app.emit('before-quit', { preventDefault() {} });
  endTools({ launchId: 'launch-1', tokenHash: 'h' });
  assert.deepEqual(ctx.logCalls.filter(([level]) => level === 'error'), []);
});

test('a session that exits ends its tools once, and tells OpenCode', async () => {
  const ctx = await fresh();
  const wiring = ctx.first('createWireSessionPty').args[0];
  const { endSessionTools } = wiring.exit();
  const cleared = [];
  ctx.stubs['db.clearControlTokenHash'] = (hash) => { cleared.push(hash); };
  const session = { tools: { launchId: null, tokenHash: 'hash-1' }, opencode: true };
  endSessionTools(session);
  endSessionTools(session);
  assert.deepEqual(cleared, ['hash-1']);
  assert.equal(session.tools, null);
  assert.deepEqual(ctx.fakes.opencode.calls.filter(([name]) => name === 'exited').length, 2);
  endSessionTools({ tools: null });
});
