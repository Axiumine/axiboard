// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whose token an exit clears after a restart, and the clean-up at the start.
const assert = require('node:assert/strict');
const { inApp } = require('./helpers/session-tools-world');

// --- Whose token an exit clears, after a restart ---

inApp('of several kept processes of one session, the exit of one clears only its own token', async (world) => {
  const { terminals } = world;
  const sha256 = (text) => require('node:crypto').createHash('sha256').update(text).digest('hex');
  const hashIn = (cli) => sha256(cli.token === 'unset' ? world.serversOf(cli).axiboard.headers.Authorization.slice('Bearer '.length) : cli.token);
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
      assert.deepEqual(
        terminals.map(({ labels }) => labels.sid),
        [id, id],
        label,
      );
      assert.notEqual(hashIn(older), hashIn(newer), label);
      assert.equal(world.hashOf(id), hashIn(newer), label);
      const fileCount = () => world.files().length * (runtime === 'claude' ? 1 : 0) + (runtime === 'codex' ? terminals.length : 0);
      assert.equal(fileCount(), 2, label);

      const restart = async () => {
        await app.quit();
        app = await world.start({ engine: 'hc' });
      };
      if (first === 'the newer one') terminals.reverse();
      await restart();
      assert.deepEqual([[...app.activeSessions.keys()], app.ptyOf(id).address], [[id], terminals[0].address], label);
      assert.equal((await world.use(newer, 'list_projects')).length, 1, label);
      assert.equal(await world.ask(older, 'tools/list'), 401, `${label}: its token was replaced`);

      if (first === 'the older one') {
        await app.endTerminal(olderTerminal.address);
        assert.deepEqual((await world.ask(newer, 'tools/list')).tools?.length, 39, `${label}: the newer one's token still works`);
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
  const sha256 = (text) => require('node:crypto').createHash('sha256').update(text).digest('hex');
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
      const run = app.core.calls.find((call) => call.method === 'terminal.run').params;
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
    terminals.push({
      address: 't1',
      state: 'live',
      cwd: folders.app,
      labels: world.plain({
        app: 'axiboard',
        kind: 'cli',
        runtime: 'claude',
        projectPath: folders.app,
        sid: id,
        launchId: id,
        tokenHash,
      }),
    });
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
  terminals.push({
    address: 't1',
    state: 'live',
    cwd: folders.app,
    labels: {
      app: 'axiboard',
      kind: 'cli',
      runtime: 'claude',
      projectPath: folders.app,
      sid: 'kept',
      tokenHash: hash,
    },
  });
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
  app.tokens.issue = (id) => {
    const token = issue(id);
    hashes.add(world.hashOf(id));
    return token;
  };
  for (const runtime of ['claude', 'codex']) {
    await app.open(`failed-${runtime}`, { runtime });
    await world.until(() => !app.activeSessions.has(`failed-${runtime}`), 'it fails');
  }
  assert.equal(hashes.size, 4);
  const said = check(app, 'failed starts');
  assert.ok(said.includes('could not start this terminal in herdr-core: refused: ') && said.includes('"tokenHash":"[hash]"'), 'the rest is said as it was');
  await app.quit();

  // Not picked up, or not even listed: both are logged.
  for (const [method, logged] of [
    ['terminal.attach', /could not pick up/],
    ['terminal.list', /could not list kept sessions/],
  ]) {
    fails = method;
    app = await world.start({ engine: 'hc', onCall });
    check(app, method);
    assert.ok(app.errors.length > 0 && app.errors.every((text) => logged.test(text) && text.includes('diagnostic withheld')), app.errors.join('\n').slice(0, 500));
    assert.deepEqual([...app.activeSessions.keys()], []);
    app.errors.length = 0;
    await app.crash();
  }
  fails = null;
  app = await world.start({ engine: 'hc', onCall });
  check(app, 'picked up');
  assert.deepEqual([...app.activeSessions.keys()].sort(), ['branched', 'kept-codex']);
});
