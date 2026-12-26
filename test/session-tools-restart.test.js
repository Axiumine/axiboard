// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whose token an exit clears after a restart, and the clean-up at the start.
const assert = require('node:assert/strict');
const { inApp } = require('../testing/session-tools-world');

// --- Whose token an exit clears, after a restart ---

inApp('of several kept processes of one session, the exit of one clears only its own token', async (world) => {
  const { terminals } = world;
  const sha256 = text => require('node:crypto').createHash('sha256').update(text).digest('hex');
  const hashIn = cli => sha256(cli.token === 'unset' ? world.serversOf(cli).axiboard.headers.Authorization.slice('Bearer '.length) : cli.token);
  for (const runtime of ['claude', 'codex']) {
    for (const first of ['the older one', 'the newer one']) {
      const id = `${runtime}-${first}`.replace(/\W+/g, '-');
      const label = `${runtime}, ${first} is picked up`;
      // The first start runs where it cannot be attached, so the session is started again.
      let failAttach = true;
      let app = await world.start({
        engine: 'hc',
        onCall: (msg, { fail }) => {
          if (msg.method !== 'terminal.attach' || !failAttach) return false;
          fail('busy', 'later');
          return true;
        },
      });
      await app.open(id, { runtime });
      await world.until(() => !app.activeSessions.has(id), `${label}: it is lost`);
      const older = world.runCli(app.started.at(-1));
      failAttach = false;
      const newer = await app.cli(id, { runtime });
      const [olderTerminal, newerTerminal] = terminals;
      assert.deepEqual(terminals.map(({ labels }) => labels.sid), [id, id], label);
      assert.notEqual(hashIn(older), hashIn(newer), label);
      assert.equal(world.hashOf(id), hashIn(newer), label);
      const fileCount = () => world.files().length * (runtime === 'claude' ? 1 : 0) + (runtime === 'codex' ? terminals.length : 0);
      assert.equal(fileCount(), 2, label);

      const restart = async () => { await app.quit(); app = await world.start({ engine: 'hc' }); };
      if (first === 'the newer one') terminals.reverse();
      await restart();
      assert.deepEqual([[...app.activeSessions.keys()], app.ptyOf(id).address], [[id], terminals[0].address], label);
      assert.equal((await world.use(newer, 'list_projects')).length, 1, label);
      assert.equal(await world.ask(older, 'tools/list'), 401, `${label}: its token was replaced`);

      if (first === 'the older one') {
        await app.endTerminal(olderTerminal.address);
        assert.deepEqual((await world.ask(newer, 'tools/list')).tools?.length, 32, `${label}: the newer one's token still works`);
        assert.equal(world.hashOf(id), hashIn(newer), label);
        assert.equal(fileCount(), 1, label);
        await restart();
        assert.equal((await world.use(newer, 'list_projects')).length, 1, `${label}: it is picked up now`);
        await app.endTerminal(newerTerminal.address);
      } else {
        await app.endTerminal(newerTerminal.address);
        assert.deepEqual([world.hashOf(id), fileCount()], [null, 1], label);
        // The row has another process's token by now: not the older one's.
        const token = app.tokens.issue(id);
        await restart();
        assert.equal(app.ptyOf(id).address, olderTerminal.address, label);
        await app.endTerminal(olderTerminal.address);
        assert.equal(app.tokens.resolve(token), id, label);
        world.db.setControlTokenHash(id, null);
      }
      assert.deepEqual([world.files(), world.hashes(), app.errors], [[], 0, []], label);
      await app.crash();
      terminals.length = 0;
    }
  }
});

inApp('the hash of its token is in a label from the start, and stays there when the id changes, also before a restart', async (world) => {
  const { terminals } = world;
  const sha256 = text => require('node:crypto').createHash('sha256').update(text).digest('hex');
  const tokenOf = (runtime, cli, id) => (runtime === 'codex' ? cli.token : world.fileToken(`${id}.json`));
  for (const runtime of ['claude', 'codex']) {
    for (const changes of ['before the restart', 'after the restart', 'before and after']) {
      const label = `${runtime}, ${changes}`;
      const id = label.replace(/\W+/g, '-');
      let app = await world.start({ engine: 'hc' });
      const cli = await app.cli(id, { runtime });
      const token = tokenOf(runtime, cli, id);
      const hash = sha256(token);
      // In the very request that starts it.
      const run = app.core.calls.find(call => call.method === 'terminal.run').params;
      assert.deepEqual([run.labels.tokenHash, world.hashOf(id), app.sessionOf(id).tools.tokenHash], [hash, hash, hash], label);
      assert.equal(JSON.stringify(run.labels).includes(token), false, label);

      // A Codex session gets a new id once. Then only Claude's change.
      let current = id;
      let step = 0;
      const change = async () => {
        step += 1;
        const next = runtime === 'claude' ? `${id}-${step}` : `0000000${step}-0000-4000-8000-${String(id.length).padStart(12, '0')}`;
        if (runtime === 'claude') {
          app.changeId(current, next);
        } else if (step === 1) {
          const file = world.at(`rollout-2025-01-01T00-00-00-${next}.jsonl`);
          const payload = { id: next, originator: app.sessionOf(current).pendingLaunch.tag, cwd: world.folders.app, timestamp: new Date().toISOString() };
          world.fs.writeFileSync(file, `${JSON.stringify({ type: 'session_meta', payload })}\n`);
          app.context.resolvePendingLaunches([file], 'codex');
          assert.ok(app.activeSessions.has(next), label);
        } else {
          return;
        }
        current = next;
        await world.until(() => terminals[0].labels.sid === current, `${label}: the label changes`);
        assert.equal(terminals[0].labels.tokenHash, hash, label);
      };
      if (changes !== 'after the restart') await change();
      await app.quit();
      app = await world.start({ engine: 'hc' });
      assert.equal(app.sessionOf(current).tools.tokenHash, hash, label);
      if (changes !== 'before the restart') await change();
      assert.equal((await world.use(cli, 'list_sessions'))[0].sessionId, current, label);
      assert.equal(world.hashOf(current), hash, label);
      // Other sessions, also one under its first id, keep theirs.
      const other = app.tokens.issue(id === current ? 'other' : id);
      await app.endTerminal(terminals[0].address);
      assert.deepEqual([world.hashOf(current), app.tokens.resolve(other), world.files(), app.errors], [null, id === current ? 'other' : id, [], []], label);
      world.db.clearControlTokenHashes();
      await app.crash();
    }
  }
});

inApp('without the label, or with one that is not a hash, the exit of a kept session clears no token', async (world) => {
  const { terminals, folders, db } = world;
  const hash = 'a1'.repeat(32);
  const labels = [undefined, null, '', 'a1', hash.slice(1), `${hash}0`, hash.toUpperCase(), ` ${hash}`, `${hash}\n`, hash.replace('a', 'g'), '%', 7, true, {}, [hash]];
  for (const [i, tokenHash] of labels.entries()) {
    const what = JSON.stringify(tokenHash) ?? 'no label';
    const id = `kept-${i}`;
    terminals.push({ address: 't1', state: 'live', cwd: folders.app, labels: world.plain({
      app: 'axiboard', kind: 'cli', runtime: 'claude', projectPath: folders.app, sid: id, launchId: id, tokenHash,
    }) });
    db.setControlTokenHash(id, hash);
    db.setControlTokenHash('other', 'b2'.repeat(32));
    const app = await world.start({ engine: 'hc' });
    assert.deepEqual(world.plain(app.sessionOf(id).tools), { launchId: id, tokenHash: null }, what);
    await app.endTerminal('t1');
    assert.deepEqual([world.hashOf(id), world.hashOf('other')], [hash, 'b2'.repeat(32)], what);
    assert.deepEqual(app.errors, [], what);
    await app.crash();
    db.clearControlTokenHashes();
  }
  // With the right label it does, whatever the row of its id says.
  terminals.push({ address: 't1', state: 'live', cwd: folders.app, labels: {
    app: 'axiboard', kind: 'cli', runtime: 'claude', projectPath: folders.app, sid: 'kept', tokenHash: hash,
  } });
  db.setControlTokenHash('kept', 'b2'.repeat(32));
  db.setControlTokenHash('elsewhere', hash);
  const app = await world.start({ engine: 'hc' });
  await app.endTerminal('t1');
  assert.deepEqual([world.hashOf('kept'), world.hashOf('elsewhere')], ['b2'.repeat(32), null]);
});

inApp('the hash of a token leaves the main process only in its label, whatever herdr-core says', async (world) => {
  const { terminals } = world;
  // As if herdr-core quoted the whole request, or every record it has, in its errors.
  let fails = null;
  const onCall = (msg, { core }) => {
    if (msg.method !== fails) return false;
    const said = { request: msg.params, records: terminals };
    core.toEngine.write(world.frame({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `refused: ${JSON.stringify(said)}`, data: { kind: 'broken', said } } }));
    return true;
  };
  const hashes = new Set();
  const check = (app, what) => {
    const shared = app.shared();
    for (const hash of hashes) assert.equal(shared.includes(hash), false, what);
    for (const recorded of app.core.calls) {
      const call = structuredClone(recorded); // the fake core keeps these very labels
      if (call.method === 'terminal.run') delete call.params.labels.tokenHash;
      for (const hash of hashes) assert.equal(JSON.stringify(call).includes(hash), false, `${what}: ${call.method}`);
    }
    return shared;
  };

  let app = await world.start({ engine: 'hc', onCall });
  const results = [];
  for (const runtime of ['claude', 'codex']) {
    const cli = await app.cli(`kept-${runtime}`, { runtime, projectId: 'p1' });
    hashes.add(world.hashOf(`kept-${runtime}`));
    for (const tool of ['list_projects', 'list_sessions']) results.push(await world.use(cli, tool));
    results.push(await world.ask(cli, 'tools/list'));
  }
  await app.open('kept-claude', { isNew: false });
  app.changeId('kept-claude', 'branched');
  assert.equal(hashes.size, 2);
  for (const hash of hashes) assert.equal(JSON.stringify(results).includes(hash), false);
  const shared = check(app, 'working sessions');
  assert.ok(shared.includes('branched') && shared.includes('mcp_servers.axiboard.url'), 'the search sees what it should');

  fails = 'terminal.run';
  const { issue } = app.tokens;
  app.tokens.issue = (id) => { const token = issue(id); hashes.add(world.hashOf(id)); return token; };
  for (const runtime of ['claude', 'codex']) {
    await app.open(`failed-${runtime}`, { runtime });
    await world.until(() => !app.activeSessions.has(`failed-${runtime}`), 'it fails');
  }
  assert.equal(hashes.size, 4);
  const said = check(app, 'failed starts');
  assert.ok(said.includes('could not start this terminal in herdr-core: refused: ') && said.includes('"tokenHash":"[hash]"'), 'the rest is said as it was');
  await app.quit();

  // Not picked up, or not even listed: both are logged.
  for (const [method, logged] of [['terminal.attach', /could not pick up/], ['terminal.list', /could not list kept sessions/]]) {
    fails = method;
    app = await world.start({ engine: 'hc', onCall });
    check(app, method);
    assert.ok(app.errors.length > 0 && app.errors.every(text => logged.test(text) && text.includes('diagnostic withheld')), app.errors.join('\n').slice(0, 500));
    assert.deepEqual([...app.activeSessions.keys()], []);
    app.errors.length = 0;
    await app.crash();
  }
  fails = null;
  app = await world.start({ engine: 'hc', onCall });
  check(app, 'picked up');
  assert.deepEqual([...app.activeSessions.keys()].sort(), ['branched', 'kept-codex']);
});

// --- The clean-up at the start ---

inApp('at the start, only the files of processes that are gone are removed', async (world) => {
  const { fs, path, folders, terminals, mcpDir } = world;
  const cli = { app: 'axiboard', kind: 'cli', runtime: 'claude', projectPath: folders.app };
  const record = (address, labels) => ({ address, state: 'live', cwd: folders.app, labels: { ...cli, ...labels } });
  const others = ['forbid.txt', 'notes', 'b.json.bak', 'two words.json'];
  const sessionFiles = ['gone.json', 'gone.settings.json', 'gone.0f3c.json', 'kept.json', 'kept.0f3c.json', 'launch.json', 'current.json', 'failed.json', 'failed-launch.json'];
  const prepare = () => {
    fs.rmSync(mcpDir, { recursive: true, force: true });
    fs.mkdirSync(mcpDir);
    for (const name of [...sessionFiles, ...others]) fs.writeFileSync(path.join(mcpDir, name), name);
    fs.symlinkSync(path.join(mcpDir, 'notes'), path.join(mcpDir, 'linked.json'));
  };
  const all = [...sessionFiles, ...others, 'linked.json'].sort();
  const kept = all.filter(name => !name.startsWith('gone') && name !== 'linked.json');

  terminals.push(
    record('t1', { sid: 'kept', launchId: 'kept' }), // also as an older build left it, with only its sid
    record('t2', { sid: 'current', launchId: 'launch' }),
    record('t3', { sid: 'failed', launchId: 'failed-launch' }),
    record('t4', { sid: 'kept' }), // not picked up: there is one with this id
    record('t5', { sid: 'terminal', kind: 'terminal', runtime: undefined }),
  );
  const failAttach = (msg, { fail }) => {
    if (msg.method !== 'terminal.attach' || msg.params.terminal !== 't3') return false;
    fail('busy', 'cannot attach');
    return true;
  };
  prepare();
  let app = await world.start({ engine: 'hc', onCall: failAttach });
  assert.deepEqual([...app.activeSessions.keys()].sort(), ['current', 'kept', 'terminal']);
  assert.deepEqual(world.files(), kept);
  assert.equal(fs.readFileSync(path.join(mcpDir, 'notes'), 'utf8'), 'notes');
  assert.equal(app.errors.length, 1, 'the one that could not be picked up');
  await app.crash();

  // Records whose labels are not all there, as herdr-core lists them.
  const withLabels = labels => record('t9', labels);
  const list = async (records) => {
    prepare();
    terminals.splice(0, terminals.length);
    app = await world.start({
      engine: 'hc',
      onCall(msg, { core }) {
        if (msg.method !== 'terminal.list') return false;
        world.reply(core, msg, { terminals: records });
        return true;
      },
    });
    const left = world.files();
    await app.crash();
    return left;
  };
  const known = [record('t1', { sid: 'kept', launchId: 'kept' }), record('t2', { sid: 'current', launchId: 'launch' })];
  const failedOne = { sid: 'failed', launchId: 'failed-launch' };
  assert.deepEqual(await list([...known, withLabels({ ...failedOne, runtime: 7, kind: {}, projectPath: [] })]), kept, 'its ids can be read');
  for (const sid of [undefined, '', 7]) {
    assert.deepEqual(await list([...known, withLabels({ sid, launchId: 'failed-launch' })]),
      kept.filter(name => name !== 'failed.json'), 'the id its files have can be read');
  }
  assert.deepEqual(await list([]), [...others].sort(), 'herdr-core runs nothing');
  const nothingKnown = {
    'no labels': { address: 't9', state: 'live' },
    'labels that are not there': { address: 't9', state: 'live', labels: null },
    'empty labels': { address: 't9', state: 'live', labels: {} },
    'an empty id': withLabels({ sid: '' }),
    'an id that is not text': withLabels({ sid: 7 }),
    'a launch id that is not text': withLabels({ sid: 'failed', launchId: 7 }),
    'an empty launch id': withLabels({ sid: 'failed', launchId: '' }),
    'no record': null,
    'a record that is not one': 'live',
  };
  for (const [what, one] of Object.entries(nothingKnown)) {
    for (const records of [[one], [...known, one], [one, ...known]]) assert.deepEqual(await list(records), all, what);
  }

  // What cannot come from herdr-core as it is, and what is open in this run.
  const clean = async (records, open = []) => {
    prepare();
    app = await world.start({ engine: 'missing' });
    app.context.records = records;
    app.read('keptSessionIds = recordedIds(records)');
    for (const [id, session] of open) app.activeSessions.set(id, session);
    app.read('sessionTools.server.removeEndedFiles()');
    const left = world.files();
    await app.crash();
    return left;
  };
  const unreadable = (labels, name) => ({
    ...record('t9'), labels: Object.defineProperty({ ...labels }, name, { get() { throw new Error(`${name} cannot be read`); } }),
  });
  assert.deepEqual(await clean([...known, unreadable({ launchId: 'failed-launch' }, 'sid')]), kept.filter(name => name !== 'failed.json'));
  assert.deepEqual(await clean([...known, unreadable({ sid: 'failed' }, 'launchId')]), all);
  assert.deepEqual(await clean([...known, { get labels() { throw new Error('no labels'); } }]), all);
  for (const [id, session] of [['kept', {}], ['x', { realSessionId: 'kept' }], ['x', { tools: { launchId: 'kept' } }]]) {
    assert.deepEqual(await clean([], [[id, session]]), [...others, 'kept.json', 'kept.0f3c.json'].sort(), JSON.stringify([id, session]));
  }
});

inApp('a file goes only when herdr-core says that its program has ended, in words that are known', async (world) => {
  const { fs, path, folders, terminals, mcpDir } = world;
  const FILES = ['current.json', 'gone.json', 'launch.json', 'launch.x.json', 'other.json'];
  const start = async (options) => {
    fs.rmSync(mcpDir, { recursive: true, force: true });
    fs.mkdirSync(mcpDir);
    for (const name of FILES) fs.writeFileSync(path.join(mcpDir, name), name);
    const app = await world.start({ engine: 'hc', ...options });
    const result = { files: world.files(), adopted: [...app.activeSessions.keys()].sort(), errors: app.errors.length };
    await app.crash();
    return result;
  };
  const other = { address: 't1', state: 'live', cwd: folders.app, labels: { app: 'axiboard', kind: 'cli', runtime: 'claude', projectPath: folders.app, sid: 'other', launchId: 'other' } };
  const odd = state => ({ ...other, ...state, address: 't2', labels: { ...other.labels, sid: 'current', launchId: 'launch' } });

  // [what the record says, whether its files stay, whether the session is picked up]
  const records = [
    [{ state: 'live' }, true, true],
    [{ state: 'live', reason: null }, true, true],
    [{ state: 'live', reason: '' }, true, true],
    [{ state: 'live', reason: 'killed' }, true, false],
    [{ state: 'live', reason: 'something' }, true, false],
    ...[undefined, null, '', 'starting', 'LIVE', 'Finished', 'removed', 'killed', 'exited', 7, true, {}, ['finished']].map(state => [{ state }, true, false]),
    [{ reason: 'killed', state: undefined }, true, false],
    [{ state: 'starting', reason: 'killed' }, true, false],
    ...['exited', 'something', 'KILLED', 7, true, {}, ['killed']].map(reason => [{ state: 'finished', reason }, true, false]),
    [{ state: 'finished' }, false, false],
    [{ state: 'finished', reason: null }, false, false],
    [{ state: 'finished', reason: '' }, false, false],
    [{ state: 'finished', reason: 'killed' }, false, false],
  ];
  for (const [state, stays, isPickedUp] of records) {
    for (const order of [[other, odd(state)], [odd(state), other]]) {
      terminals.splice(0, terminals.length, ...world.plain(order));
      assert.deepEqual(await start(), {
        files: stays ? FILES.filter(name => name !== 'gone.json') : ['other.json'],
        adopted: isPickedUp ? ['current', 'other'] : ['other'],
        errors: 0,
      }, JSON.stringify(state));
    }
  }

  // Answers that are not a list. [the answer, how many errors are logged]
  const answers = [
    [{}, 0], [{ terminals: null }, 0], [{ terminals: 0 }, 0], [{ terminals: '' }, 0], [{ terminals: false }, 0], [[], 0], ['', 0], [0, 0],
    [null, 1], [{ terminals: {} }, 1], [{ terminals: 'live' }, 1], [{ terminals: { length: 0 } }, 1], [{ terminals: [null] }, 1],
    [{ terminals: [other, null] }, 1],
  ];
  terminals.splice(0, terminals.length, world.plain(other));
  for (const [answer, errors] of answers) {
    const onCall = (msg, { core }) => {
      if (msg.method !== 'terminal.list') return false;
      world.reply(core, msg, answer);
      return true;
    };
    assert.deepEqual(await start({ onCall }), { files: FILES, adopted: [], errors }, JSON.stringify(answer));
  }
  // And one that is, and is empty.
  terminals.splice(0, terminals.length);
  assert.deepEqual(await start(), { files: [], adopted: [], errors: 0 });
});

inApp('without the list of what herdr-core runs, nothing is removed', async (world) => {
  const { fs, path, mcpDir } = world;
  const files = ['gone.0f3c.json', 'gone.json'];
  fs.mkdirSync(mcpDir);
  for (const name of files) fs.writeFileSync(path.join(mcpDir, name), name);
  const failList = (msg, { fail }) => {
    if (msg.method !== 'terminal.list') return false;
    fail('broken', 'no list');
    return true;
  };
  const starts = {
    'herdr-core is not there': [{ engine: 'missing' }, 0],
    'its list fails': [{ engine: 'hc', onCall: failList }, 1],
    'it speaks another language': [{
      engine: 'hc',
      onCall: (msg, { fail }) => {
        if (msg.method !== 'events.subscribe') return false;
        fail('broken', 'no events');
        return true;
      },
    }, 1],
  };
  for (const [what, [options, errors]] of Object.entries(starts)) {
    const app = await world.start(options);
    assert.deepEqual([world.files(), app.errors.length], [files, errors], what);
    assert.notEqual(app.server.url(), '', what);
    // A file that may be in use is not replaced either.
    const cli = await app.cli('gone', { mcpEmulation: false });
    assert.equal((await world.use(cli, 'list_projects')).length, 1, what);
    assert.equal(fs.readFileSync(path.join(mcpDir, 'gone.json'), 'utf8'), 'gone.json', what);
    if (options.engine === 'hc' && !app.context.hcEngine) assert.equal(app.ptyOf('gone').address, undefined);
    await app.exit('gone');
    world.terminals.length = 0;
    await app.crash();
  }
  world.db.setSetting('global', { terminalEngine: 'inside' });
  const off = await world.start({ engine: 'hc' });
  assert.deepEqual([world.files(), off.errors], [files, []], 'herdr-core is turned off');
  await off.crash();
  world.db.deleteSetting('global');

  const listed = await world.start({ engine: 'hc' });
  assert.deepEqual([world.files(), listed.errors], [[], []]);
});

inApp('whatever herdr-core answers for its list, the app starts and sessions open in it', async (world) => {
  const { fs, path, mcpDir } = world;
  const hash = 'a1b2'.repeat(16);
  const answers = {
    'an error with a hash after a control character': id => JSON.stringify({ id, error: { message: `\u001b${hash}`, data: { said: [`\b${hash}`] } } }),
    'one that cannot be cleaned': id => `{"id":${id},"error":{"message":{"toString":1},"said":"${hash}"}}`,
    'one that cannot be parsed': id => `{"id":${id},"result":{"terminals":["${hash}\\u[hash]`,
    'one that does not even say what it answers': () => hash,
  };
  fs.mkdirSync(mcpDir);
  for (const [what, answer] of Object.entries(answers)) {
    fs.writeFileSync(path.join(mcpDir, 'gone.json'), '{}');
    const app = await world.start({
      engine: 'hc',
      onCall(msg, { core }) {
        if (msg.method !== 'terminal.list') return false;
        core.toEngine.write(world.textFrame(answer(msg.id)));
        return true;
      },
    });
    assert.equal(app.read('terminalEngineStatus').engine, 'hc', what);
    assert.equal(app.errors.length, 1, what);
    assert.match(app.errors[0], /could not list kept sessions/, what);
    assert.equal(app.shared().includes(hash), false, what);
    for (const runtime of ['claude', 'codex']) {
      assert.equal((await app.open(`${runtime}-session`, { runtime })).ok, true, what);
      assert.notEqual(app.ptyOf(`${runtime}-session`).channel, null, what);
      await app.exit(`${runtime}-session`);
    }
    assert.ok(world.files().includes('gone.json'), what);
    world.terminals.length = 0;
    await app.crash();
  }
});

inApp('the clean-up comes before any call or launch, and an error in it stops nothing', async (world) => {
  const { fs, path, mcpDir } = world;
  fs.mkdirSync(mcpDir);
  fs.writeFileSync(path.join(mcpDir, 'gone.json'), '{}');
  // What is there when the server starts to listen, and when each launch that waited goes on.
  const seen = [];
  const app = await world.start({ engine: 'hc', hold: true, ready: false });
  const { start } = app.server;
  app.server.start = (port) => { seen.push(['server', world.files()]); return start(port); };
  const openings = ['claude', 'codex', 'opencode'].map(runtime => app.open(runtime, { runtime, mcpEmulation: false }));
  app.hooks = { graph: () => seen.push(['launch', world.files()]) };
  app.release();
  for (const opening of openings) assert.equal((await opening).ok, true);
  assert.deepEqual(seen[0], ['server', []]);
  assert.deepEqual(seen.filter(([what]) => what === 'launch').map(([, files]) => files.includes('gone.json')), [false, false, false]);
  assert.deepEqual(app.errors, []);
  await app.quit();

  // The folder is a link to somebody else's: it is left alone, and the app goes on without files.
  const theirs = world.at('theirs');
  fs.mkdirSync(theirs);
  fs.writeFileSync(path.join(theirs, 'package.json'), '{}');
  fs.rmSync(mcpDir, { recursive: true });
  fs.symlinkSync(theirs, mcpDir);
  const linked = await world.start({ engine: 'hc' });
  assert.deepEqual([fs.readdirSync(theirs), linked.errors.length], [['package.json'], 1]);
  assert.notEqual(linked.server.url(), '');
  assert.deepEqual(world.serversOf(await linked.cli('without')), {});
  assert.deepEqual([fs.readdirSync(theirs), world.hashOf('without')], [['package.json'], null]);
});
