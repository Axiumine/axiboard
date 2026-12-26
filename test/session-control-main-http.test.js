// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every tool of the core as main.js connects it, used over HTTP, over the real database.
const srcPaths = require('../testing/paths');
const { test } = require('../testing/session-control-main-app');
const { spawnWholeApp } = require('../testing/session-control-main-world');
const assert = require('node:assert/strict');

/** Run `body` with the whole app under Electron, and check that it ran to the end. */
function onWholeApp(body) {
  const result = spawnWholeApp(body);
  assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
  assert.match(result.stdout, /finished$/, 'it ran to the end');
}

test("the core asks OpenCode's service what a session does, through opencode-tools.js", () => {
  onWholeApp(`
    const tools = app.read('opencodeTools');
    const asked = [];
    tools.state = (id) => { asked.push(id); return id === 'oc' ? Promise.resolve('working') : null; };
    assert.equal(await deps.agentState('oc'), 'working');
    assert.equal(deps.agentState('claude'), null);
    assert.deepEqual(asked, ['oc', 'claude']);
    // A session whose terminal has closed is stopped in the service by its id (R83).
    const ended = [];
    tools.stopEnded = (id, folder) => { ended.push([id, folder]); return Promise.resolve({ stopped: true, automations: 0 }); };
    assert.deepEqual(plain(await deps.stopEnded('ses_x', folders.app)), { stopped: true, automations: 0 });
    assert.deepEqual(ended, [['ses_x', folders.app]]);
    assert.deepEqual(app.errors, []);
  `);
});

test("an OpenCode session's agent is stopped in its service before its terminal closes, which closes anyway", () => {
  onWholeApp(`
    // Each OpenCode session's process ends at the end, also when an assertion fails: what its start prepared waits for it.
    try {
      const tools = app.read('opencodeTools');
      const sentence = 'Axiboard could not confirm that this session stopped.';
      const asked = [];
      let finish = null;
      tools.stop = (key, session) => {
        asked.push([key, session === app.activeSessions.get(key), session.pty.kills]);
        return new Promise((resolve) => { finish = resolve; });
      };
      const open = async (id) => { await app.open(id, folders.app, { runtime: 'opencode' }); return app.activeSessions.get(id); };
      const stopWith = async (id, agent) => {
        const session = await open(id);
        const stopping = deps.stopSession(id);
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual([session.stopRequested, session.pty.kills], [true, 0], id + ': its terminal waits for the agent');
        finish(agent);
        const result = plain(await stopping);
        assert.equal(session.pty.kills, 1, id + ': and closes');
        session.pty.exit(); // its process ends: what its start prepared goes
        return result;
      };
      assert.deepEqual(await stopWith('oc1', { stopped: true, automations: 2 }), { ok: true, automations: 2 });
      assert.deepEqual(await stopWith('oc2', { stopped: false, automations: 'not checked' }),
        { ok: false, error: sentence, unconfirmed: true, automations: 'not checked' });
      assert.deepEqual(await stopWith('oc3', null), { ok: true }, 'no service: its terminal alone, as before');
      assert.deepEqual(asked.map(([key, isIt, kills]) => [key, isIt, kills]), [['oc1', true, 0], ['oc2', true, 0], ['oc3', true, 0]]);
      // An error of the stop itself: the terminal still closes, and the stop is not confirmed.
      tools.stop = () => Promise.reject(new Error('no answer'));
      const broken = await open('oc4');
      assert.deepEqual(plain(await deps.stopSession('oc4')), { ok: false, error: sentence, unconfirmed: true });
      assert.equal(broken.pty.kills, 1);
      assert.equal(app.errors.length, 1);
      broken.pty.exit();
      // A session that ends meanwhile is not ended again.
      tools.stop = () => new Promise((resolve) => { finish = resolve; });
      const ending = await open('oc5');
      const stopping = deps.stopSession('oc5');
      ending.pty.exit();
      finish({ stopped: true, automations: 0 });
      assert.deepEqual(plain(await stopping), { ok: true, automations: 0 });
      assert.equal(ending.pty.kills, 0);
      // Where the app does not use the service, the terminal alone, at once, as before.
      tools.stop = () => null;
      const plainOne = await open('oc6');
      assert.deepEqual(plain(app.read("getHandler('stop-session')").fn(null, 'oc6')), { ok: true });
      assert.equal(plainOne.pty.kills, 1);
      plainOne.pty.exit();
      // The tool says it too.
      await app.start();
      tools.stop = () => Promise.resolve({ stopped: false, automations: 0 });
      const lead = await app.open('lead', folders.app, { projectId: 'p1' });
      const child = await app.use(lead, 'start_session', { prompt: 'Do it', cli: 'opencode' });
      assert.equal(child.error, undefined);
      const started = app.activeSessions.get(child.value.sessionId);
      assert.deepEqual(await app.use(lead, 'stop_session', { sessionId: child.value.sessionId }), { error: sentence });
      assert.equal(started.pty.kills, 1);
      started.pty.exit();
      assert.deepEqual(app.errors.length, 1);
    } finally {
      for (const session of app.activeSessions.values()) if (!session.exited) session.pty.exit();
    }
  `);
});

test('all six tools work over HTTP, from the first session to one that has ended', () => {
  onWholeApp(`
    await app.start();
    const lead = await app.open('lead', folders.app, { projectId: 'p1' });
    app.index('lead', folders.app, [['user', 'Build it']], { aiTitle: 'The lead' });

    const { value: listed } = await app.use(lead, 'list_projects');
    assert.deepEqual(listed, [
      { id: 'p1', name: 'App', root: folders.app, defaultFolder: folders.app, folders: [{ path: folders['app-api'], mode: 'in-place' }],
        tracks: [{ id: 't1', name: 'Api', folder: folders['app-api'] }] },
      { id: 'p2', name: 'Other', root: folders.other, defaultFolder: folders.other, folders: [], tracks: [] },
    ].sort((a, b) => listed.findIndex(p => p.id === a.id) - listed.findIndex(p => p.id === b.id)));

    // start_session: through the real launcher and open-terminal.
    const { value: child } = await app.use(lead, 'start_session', { prompt: 'Fix the tests', name: 'tests', track: 'api', effort: 'low' });
    assert.deepEqual({ ...child, sessionId: null }, { sessionId: null, name: 'tests', projectId: 'p1', projectName: 'App', folder: folders['app-api'], cli: 'claude' });
    const terminal = app.ptyOf(child.sessionId);
    assert.equal(terminal.options.cwd, folders['app-api']);
    assert.match(terminal.args.join(' '), /Fix the tests/);
    assert.match(terminal.args.join(' '), /'--effort' 'low'/);
    const row = db.getMeta(child.sessionId);
    const squadId = db.getMeta('lead').squadId;
    assert.ok(squadId);
    assert.deepEqual([row.launchedBy, row.squadId, row.squadName, row.projectId, row.trackId], ['lead', squadId, 'tests', 'p1', 't1']);
    assert.equal(db.getMeta('lead').squadName, 'lead');

    // list_sessions, in both scopes.
    const squad = (await app.use(lead, 'list_sessions')).value;
    assert.deepEqual(squad.map(s => [s.sessionId, s.name, s.state, s.launchedBy]).sort((a, b) => (a[1] < b[1] ? -1 : 1)),
      [['lead', 'lead', 'idle', null], [child.sessionId, 'tests', 'starting', 'lead']]);
    assert.equal(squad.find(s => s.sessionId === 'lead').title, 'The lead');
    app.index('elsewhere', folders.other, null);
    app.index('older', folders.app, null);
    const inProject = (await app.use(lead, 'list_sessions', { scope: 'project' })).value.map(s => s.sessionId);
    assert.deepEqual([...inProject].sort(), ['lead', 'older', child.sessionId].sort());
    assert.equal(inProject.at(-1), 'older', 'the running ones come first');

    // wait_for_sessions: what the terminal says reaches the core as an event.
    assert.deepEqual((await app.use(lead, 'wait_for_sessions', { sessionIds: [child.sessionId], timeoutSeconds: 1 })).value,
      { done: [], pending: [child.sessionId], timedOut: true });
    const waiting = app.use(lead, 'wait_for_sessions', { sessionIds: [child.sessionId] });
    app.work(child.sessionId);
    const states = (await app.use(lead, 'list_sessions')).value;
    assert.equal(states.find(s => s.sessionId === child.sessionId).state, 'working');
    app.rest(child.sessionId);
    assert.deepEqual((await waiting).value, { done: [{ sessionId: child.sessionId, state: 'idle' }], pending: [], timedOut: false });

    // read_session: no transcript yet, then one, then one that cannot be read.
    assert.deepEqual((await app.use(lead, 'read_session', { sessionId: child.sessionId })).value, []);
    app.index(child.sessionId, folders['app-api'], [['user', 'Fix the tests'], ['assistant', [{ type: 'text', text: 'Fixed.' }]]]);
    assert.deepEqual((await app.use(lead, 'read_session', { sessionId: child.sessionId, last: 1 })).value, [{ role: 'assistant', text: 'Fixed.' }]);
    assert.deepEqual(app.errors, []);
    fs.rmSync(db.getCachedSession(child.sessionId).sessionFile);
    assert.deepEqual(await app.use(lead, 'read_session', { sessionId: child.sessionId }), { error: FAILED });
    assert.equal(app.errors.length, 1);
    assert.equal(app.errors[0].at(-1).code, 'ENOENT', 'why is only in the log');

    // stop_session: the real stop, then the real exit.
    const exited = app.use(lead, 'wait_for_sessions', { sessionIds: [child.sessionId], until: 'exited' });
    assert.deepEqual((await app.use(lead, 'stop_session', { sessionId: child.sessionId })).value, { stopped: true });
    assert.equal(terminal.kills, 1);
    terminal.exit();
    assert.deepEqual((await exited).value.done, [{ sessionId: child.sessionId, state: 'exited' }]);
    assert.equal((await app.use(lead, 'list_sessions')).value.find(s => s.sessionId === child.sessionId).state, 'closed');
    assert.deepEqual(await app.use(lead, 'stop_session', { sessionId: 'elsewhere' }), { error: 'That session is not in your squad.' });
    assert.equal(app.errors.length, 1);
  `);
});

test('over HTTP, read_session reads each CLI\'s conversation by the rules of that CLI', () => {
  onWholeApp(`
    await app.start();
    const lead = await app.open('lead', folders.app, { projectId: 'p1' });
    const read = async (runtime, records, row = {}) => {
      const sessionFile = path.join(folders.loose, runtime + '.jsonl');
      fs.writeFileSync(sessionFile, records.map(record => JSON.stringify(record) + '\\n').join(''));
      app.index('lead', folders.app, null, { runtime, sessionFile, ...row });
      return (await app.use(lead, 'read_session', { sessionId: 'lead', last: 50 })).value;
    };
    const agents = '# AGENTS.md instructions for /Users/demo/app\\n\\n<INSTRUCTIONS>\\nBe brief.\\n</INSTRUCTIONS>';
    const reminder = 'Fix it <system-reminder>and the tests</system-reminder> now';

    const timestamp = '2026-01-01T10:00:00.000Z';
    const typed = (content, fields) => ({ type: 'user', timestamp, message: { role: 'user', content }, origin: { kind: 'human' }, ...fields });
    const claudeRecords = [
      typed(agents, { uuid: 'u1' }), typed(reminder, { uuid: 'u2' }), typed(reminder, { uuid: 'u3', origin: undefined }),
      { type: 'api-request-blob', hash: 'ab12', message: { role: 'user', content: [{ type: 'text', text: 'A piece of a request' }] } },
      { type: 'attachment', uuid: 'a1', timestamp, attachment: { type: 'queued_command', prompt: 'Use tabs', source_uuid: 'q1', commandMode: 'prompt', origin: { kind: 'human' } } },
      { type: 'assistant', uuid: 'u4', timestamp, message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } },
    ];
    const user = text => ({ role: 'user', text });
    const done = { role: 'assistant', text: 'Done.' };
    assert.deepEqual(await read('claude', claudeRecords), [user(agents), user(reminder), user('Fix it  now'), user('Use tabs'), done]);
    // A row from before rows had a runtime is Claude's.
    assert.deepEqual(await read('claude', claudeRecords, { runtime: null }), [user(agents), user(reminder), user('Fix it  now'), user('Use tabs'), done]);

    const item = (role, kind, text, id) => ({ timestamp, type: 'response_item', payload: {
      type: 'message', id, role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }],
      internal_chat_message_metadata_passthrough: { turn_id: 't1', content_item_kinds: [kind] },
    } });
    assert.deepEqual(await read('codex', [
      { timestamp, type: 'session_meta', payload: { cwd: '/Users/demo/app' } },
      item('user', 'agents_md.instructions', agents, 'msg_1'), item('user', 'user.text', '<task>' + reminder + '</task>', 'msg_2'),
      item('assistant', 'unknown', 'Looking.', 'msg_3'), item('assistant', 'unknown', 'Done.', 'msg_4'),
      { timestamp, type: 'event_msg', payload: { type: 'task_complete', last_agent_message: null, error: { message: 'Too long', codex_error_info: 'other' } } },
    ]), [user('<task>' + reminder + '</task>'), { role: 'assistant', text: 'Looking.' }, done, { role: 'assistant', text: 'Too long' }]);

    const { DatabaseSync } = require('node:sqlite');
    process.env.OPENCODE_DB = path.join(folders.loose, 'opencode.db'); app.transcripts.close(); // the worker has the environment it started with
    const database = new DatabaseSync(process.env.OPENCODE_DB);
    database.exec(\`CREATE TABLE session_v2 (id text PRIMARY KEY);
      CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, time_created integer, time_updated integer, data text)\`);
    [['user', { text: reminder, time: { created: 1 } }], ['user', { text: agents, time: { created: 2 } }],
      ['assistant', { time: { created: 3, completed: 4 }, content: [{ type: 'text', text: 'Done.' }] }]].forEach(([type, data], seq) => {
      database.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)').run('msg_' + seq, 'lead', type, seq + 1, seq, seq, JSON.stringify(data));
    });
    database.close();
    try {
      assert.deepEqual(await read('opencode', []), [user(reminder), user(agents), done]);
    } finally { require(${JSON.stringify(srcPaths.file('harnesses/opencode'))}).closeDb(); }
    assert.deepEqual(app.errors, []);
  `);
});

test('over HTTP, each call is checked: the token, its session, its folder and its id', () => {
  onWholeApp(`
    await app.start();
    const list = async (token) => {
      const { value, ...refused } = await app.use(token, 'list_sessions');
      return value ? value.map(s => s.sessionId) : refused;
    };
    const one = await app.open('one');
    const two = await app.open('two', folders.other);
    assert.deepEqual([await list(one), await list(two)], [['one'], ['two']]);
    assert.deepEqual(await list('A'.repeat(43)), { status: 401 });

    // Off in its folder, for every tool, also to start a session in a folder where they are on.
    db.setSetting('project:' + folders.app, { agentSessions: false });
    assert.deepEqual(await list(one), { error: TOOLS_OFF });
    assert.deepEqual(await app.use(one, 'start_session', { prompt: 'Do it', folder: folders.other }), { error: TOOLS_OFF });
    assert.deepEqual(await list(two), ['two']);
    db.deleteSetting('project:' + folders.app);
    assert.deepEqual(await list(one), ['one']);

    // Its id changes as it does in the app: the live session and the row, then the event.
    const session = app.activeSessions.get('one');
    session.realSessionId = 'one-forked';
    app.activeSessions.delete('one');
    app.activeSessions.set('one-forked', session);
    db.rekeySessionLaunch('one', 'one-forked');
    app.emit('session-forked', 'one', 'one-forked');
    assert.deepEqual(app.control.checkCaller('one'), { ok: true, callerId: 'one-forked' }, 'the core hears the events');
    assert.deepEqual(await list(one), ['one-forked']);
    const reopened = await app.open('one');
    assert.deepEqual([await list(one), await list(reopened)], [['one-forked'], ['one']]);
    const renewed = app.tokens.issue('one-forked');
    assert.deepEqual([await list(one), await list(renewed), await list(reopened)], [{ status: 401 }, ['one-forked'], ['one']]);

    // A session that has exited, and a plain terminal.
    app.ptyOf('two').exit();
    assert.deepEqual(await list(two), { error: NOT_OPEN });
    assert.deepEqual(await list(await app.open('terminal', folders.app, { type: 'terminal' })), { error: NOT_OPEN });

    // A connection that closes ends its wait: nothing of it stays.
    await app.open('three');
    const { signal, abort } = (() => { const c = new AbortController(); return { signal: c.signal, abort: () => c.abort() }; })();
    for (const [id, name] of [['one', 'a'], ['three', 'b']]) db.setSessionLaunch(id, { squadId: 'sq', squadName: name });
    const cut = app.use(reopened, 'wait_for_sessions', { sessionIds: ['three'], until: 'exited', timeoutSeconds: 570 }, { signal });
    setTimeout(abort, 20);
    await assert.rejects(cut, { name: 'AbortError' });
    assert.deepEqual(await list(reopened), ['one', 'three']);
    assert.deepEqual(app.errors, []);
  `);
});

test('with the real database, a new port makes the old tokens stop working, and the same port does not', () => {
  onWholeApp(`
    const net = require('node:net');
    await app.start();
    const port = db.getSetting('agentSessions:port');
    assert.equal(app.server.url(), 'http://127.0.0.1:' + port + '/mcp');
    const old = await app.open('one');
    db.setSessionLaunch('one', { launchedBy: null, squadId: 'sq', squadName: 'lead' });
    await app.server.stop();

    await app.start();
    assert.equal(db.getSetting('agentSessions:port'), port);
    assert.equal((await app.use(old, 'list_sessions')).value.length, 1, 'the same port: the token still works');
    await app.server.stop();

    // Another program has the port by now.
    const other = net.createServer(socket => socket.destroy()).listen(port, '127.0.0.1');
    await new Promise(resolve => other.once('listening', resolve));
    try {
      await app.start();
      assert.notEqual(db.getSetting('agentSessions:port'), port);
      assert.equal(app.server.url(), 'http://127.0.0.1:' + db.getSetting('agentSessions:port') + '/mcp');
      assert.deepEqual(await app.use(old, 'list_sessions'), { status: 401 });
      assert.equal([...db.getAllMeta().values()].some(row => row.controlTokenHash), false);
      assert.equal(db.getMeta('one').squadName, 'lead');
      assert.equal((await app.use(app.tokens.issue('one'), 'list_sessions')).value.length, 1);
    } finally { other.close(); }
    assert.deepEqual(app.errors, []);
  `);
});
