// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The file and the token of a session's tools, from the launch to the end of its process.
const assert = require('node:assert/strict');
const { inApp } = require('./helpers/session-tools-world');

inApp('a session that may still run in herdr-core keeps its file and its token, and has its tools again at the next start', async (world) => {
  const app = await world.start({ engine: 'hc' });
  const claude = await app.cli('claude');
  const codex = await app.cli('codex', { runtime: 'codex' });
  const before = [world.files(), world.hashOf('claude'), world.hashOf('codex')];
  // The connection is gone for good, as hc-engine.test.js shows with the real engine.
  for (const id of ['claude', 'codex']) app.ptyOf(id)._finish({ lost: true });
  assert.deepEqual([...app.activeSessions.keys()], []);
  assert.deepEqual([world.files(), world.hashOf('claude'), world.hashOf('codex')], before);
  assert.deepEqual(await world.use(claude, 'list_projects'), { error: 'This session is not open in Axiboard. Open it there to use these tools.' });
  await app.quit();

  // The app quits while herdr-core starts one: it may have started it.
  const held = [];
  const second = await world.start({ engine: 'hc', onCall: (msg) => msg.method === 'terminal.run' && held.push(msg) > 0 });
  for (const cli of [claude, codex]) assert.equal((await world.use(cli, 'list_projects')).length, 1);
  const opening = second.handlers['open-terminal']({ sender: null }, 'starting', world.folders.app, true, {});
  await world.until(() => held.length === 1, 'the request is sent');
  assert.equal((await opening).ok, true);
  await second.quit();
  assert.ok(world.files().includes('starting.json'));
  world.terminals.push({ address: 'late', state: 'live', labels: held[0].params.labels, pid: 7, cols: 80, rows: 24 });

  const third = await world.start({ engine: 'hc' });
  assert.deepEqual([...third.activeSessions.keys()].sort(), ['claude', 'codex', 'starting']);
  const starting = world.runCli({ file: held[0].params.argv[0], args: held[0].params.argv.slice(1), ...held[0].params });
  for (const cli of [claude, codex, starting]) assert.equal((await world.use(cli, 'list_projects')).length, 1);
  for (const id of ['claude', 'codex', 'starting']) await third.exit(id);
  assert.deepEqual([world.files(), world.hashes()], [[], 0]);
});

// --- A file, from the launch to the end of its process ---

inApp('a file keeps its name and its token while its session changes id, over restarts of the app', async (world) => {
  let app = await world.start({ engine: 'hc' });
  const claude = await app.cli('one');
  const codex = await app.cli('temporary', { runtime: 'codex' });
  const file = claude.args[claude.args.indexOf('--mcp-config') + 1];
  assert.equal(file, world.path.join(world.mcpDir, 'one.json'));
  const content = world.fs.readFileSync(file, 'utf8');
  const { address } = app.ptyOf('one');
  const labels = () => world.terminals.find((terminal) => terminal.address === address).labels;
  const callsAs = async (cli) => {
    const [own] = await world.use(cli, 'list_sessions');
    return own.sessionId;
  };
  const check = async (id, label) => {
    assert.deepEqual([world.files(), world.fs.readFileSync(file, 'utf8')], [['one.json'], content], label);
    assert.deepEqual([labels().sid, labels().launchId], [id, 'one'], label);
    assert.deepEqual([await callsAs(claude), world.hashes()], [id, 2], label);
    assert.deepEqual(app.errors, [], label);
  };
  await check('one', 'started');
  app.changeId('one', 'two');
  await world.until(() => labels().sid === 'two', 'the label changes');
  await check('two', 'after one change');
  for (const [from, to, how] of [
    ['two', 'three', world.acceptPlan],
    ['three', 'four', world.branch],
  ]) {
    await app.quit();
    app = await world.start({ engine: 'hc' });
    await check(from, `${from}, after a restart`);
    app.changeId(from, to, how);
    await world.until(() => labels().sid === to, 'the label changes');
    await check(to, `${to}, changed after a restart`);
  }
  await app.crash();
  app = await world.start({ engine: 'hc' });
  await check('four', 'after a crash');

  // Codex's real id, which it gets late, also after a restart.
  assert.equal(await callsAs(codex), 'temporary');
  const session = app.sessionOf('temporary');
  assert.ok(session.pendingLaunch);
  const { getHarness } = app.context;
  app.context.getHarness = (id) => ({ ...getHarness(id), readLaunchSignals: () => ({ sessionId: 'real' }), matchesLaunch: () => true });
  app.read("resolvePendingLaunches(['rollout'], 'codex')");
  app.context.getHarness = getHarness;
  assert.equal(await callsAs(codex), 'real');

  await app.exit('four');
  assert.deepEqual([world.files(), world.hashes()], [[], 1]);
  assert.equal(await world.ask(codex, 'ping').then((result) => typeof result), 'object');
  await app.exit('real');
  assert.deepEqual([world.files(), world.hashes()], [[], 0]);
});

inApp("a fork that an older build started, and any session without the new label, keeps its file's name out of the way", async (world) => {
  const { fs, path, folders, terminals } = world;
  const labels = { app: 'axiboard', kind: 'cli', runtime: 'claude', projectPath: folders.app };
  terminals.push({ address: 'old1', state: 'live', cwd: folders.app, labels: { ...labels, sid: 'older' } });
  terminals.push({ address: 'old2', state: 'live', cwd: folders.app, labels: { ...labels, sid: 'waiting', forkFrom: 'source', pendingSpawnedAt: '1000' } });
  fs.mkdirSync(world.mcpDir);
  for (const name of ['older.json', 'older.settings.json', 'waiting.json', 'gone.json']) fs.writeFileSync(path.join(world.mcpDir, name), '{}');
  const app = await world.start({ engine: 'hc' });
  assert.deepEqual(world.files(), ['older.json', 'older.settings.json', 'waiting.json']);
  app.look(world.branch('found', 'source'));
  assert.deepEqual([...app.activeSessions.keys()].sort(), ['found', 'older']);
  await world.until(() => terminals.find((terminal) => terminal.address === 'old2').labels.sid === 'found', 'the label changes');
  assert.ok(
    terminals.every((terminal) => !('launchId' in terminal.labels)),
    'no label is added to them',
  );
  await app.exit('found');
  await app.exit('older');
  assert.deepEqual(world.files(), ['older.json', 'older.settings.json', 'waiting.json'], "they are not those sessions' own");
  assert.deepEqual(app.errors, []);
});

inApp('an exit that comes after the same session was started again takes nothing from the new one', async (world) => {
  const app = await world.start();
  for (const runtime of ['claude', 'codex']) {
    const old = await app.cli(runtime, { runtime });
    world.index(runtime, runtime);
    const oldPty = app.ptyOf(runtime);
    // Closing the last window stops its terminals and forgets them at once.
    app.closeWindow();
    assert.deepEqual([oldPty.kills, app.activeSessions.size], [1, 0]);
    app.reopenWindow();
    const renewed = await app.cli(runtime, { isNew: false });
    const newPty = app.ptyOf(runtime);
    const { tools } = app.sessionOf(runtime);
    assert.equal((await world.use(renewed, 'list_projects')).length, 1);
    const before = world.serversOf(renewed);

    oldPty.exit({ exitCode: 0, signal: 1 });
    oldPty.exit({ exitCode: 0, signal: 1 });
    assert.deepEqual(world.serversOf(renewed), before, runtime);
    assert.equal((await world.use(renewed, 'list_projects')).length, 1, runtime);
    assert.equal(world.hashOf(runtime), tools.tokenHash, runtime);
    assert.equal(world.files().length, runtime === 'claude' ? 1 : 0, "the old one's file is gone");
    if (runtime === 'codex') assert.equal(await world.ask(old, 'tools/list'), 401);

    newPty.exit();
    assert.deepEqual([world.files(), world.hashes(), app.activeSessions.size], [[], 0, 0], runtime);

    // Right after a normal exit, its name is free.
    for (let i = 0; i < 2; i += 1) {
      const again = await app.cli(runtime, { isNew: false });
      assert.equal((await world.use(again, 'list_projects')).length, 1);
      assert.deepEqual([world.files(), world.hashes()], [runtime === 'claude' ? ['claude.json'] : [], 1]);
      await app.exit(runtime);
      assert.deepEqual([world.files(), world.hashes()], [[], 0]);
    }
  }
  assert.deepEqual(app.errors, []);
});

inApp('two processes of one session have their own files, and the last token is the one that works', async (world) => {
  // Two launches at the same time start only one (session-launch-once.test.js). The last window
  // closes, and the same session starts again while its old process is still there.
  const app = await world.start();
  await app.open('twice');
  app.closeWindow();
  app.reopenWindow();
  await app.open('twice');
  const clis = app.started.map(world.runCli);
  const tokens = clis.map((cli) => world.serversOf(cli).axiboard.headers.Authorization);
  assert.equal(new Set(tokens).size, 2);
  assert.equal(world.files().length, 2);
  assert.equal(await world.ask(clis[0], 'tools/list'), 401);
  assert.equal((await world.ask(clis[1], 'tools/list')).tools.length, 39);
});

inApp('however a session ends, its file and its token go with it', async (world) => {
  for (const engine of ['inside', 'hc']) {
    let app = await world.start({ engine });
    const ends = {
      'by itself': (id) => app.exit(id),
      'with Stop': async (id) => {
        assert.deepEqual(world.plain(await app.handlers['stop-session'](null, id)), { ok: true });
        if (engine === 'inside') app.ptyOf(id).exit({ exitCode: 0, signal: 1 });
        await world.until(() => !app.activeSessions.has(id), 'it stops');
        if (engine === 'hc') world.terminals.length = 0;
      },
      'after a change of id': async (id) => {
        app.changeId(id, `${id}-new`);
        await app.exit(`${id}-new`);
      },
      'while its new id is not known yet': async (id) => {
        world.branch(`${id}-unseen`, id);
        await app.exit(id);
      },
      ...(engine === 'hc' && {
        'after it was picked up': async (id) => {
          await app.quit();
          app = await world.start({ engine });
          assert.equal((await world.use(clis.get(id), 'list_projects')).length, 1);
          await app.exit(id);
        },
        'after it was picked up and changed id': async (id) => {
          await app.quit();
          app = await world.start({ engine });
          app.changeId(id, `${id}-new`);
          await app.exit(`${id}-new`);
        },
        'while the app was closed': async (id) => {
          await app.quit();
          world.terminals.length = 0;
          assert.deepEqual(world.files(), [`${id}.json`]);
          app = await world.start({ engine });
          world.db.clearControlTokenHash(world.hashOf(id)); // nothing can use it, and the next launch replaces it
        },
        'when herdr-core says it is gone': async (id) => {
          world.terminals.length = 0;
          app.ptyOf(id)._finish({});
          assert.equal(app.activeSessions.size, 0);
        },
      }),
      ...(engine === 'inside' && {
        'with the last window': async (id) => {
          const terminal = app.ptyOf(id);
          app.closeWindow();
          terminal.exit({ exitCode: 0, signal: 1 });
          app.reopenWindow();
        },
        'with the app': async (id) => {
          const terminal = app.ptyOf(id);
          await app.quit();
          assert.equal(terminal.kills, 1);
          assert.deepEqual([world.files(), world.hashOf(id)], [[], null], 'without waiting for its exit');
          // Its exit may come when the database is closed.
          const { clearControlTokenHash } = world.db;
          world.db.clearControlTokenHash = () => {
            throw new TypeError('The database connection is not open');
          };
          terminal.exit({ exitCode: 0, signal: 1 });
          world.db.clearControlTokenHash = clearControlTokenHash;
          assert.deepEqual(app.errors, []);
          app = await world.start({ engine });
        },
      }),
    };
    const clis = new Map();
    for (const [how, end] of Object.entries(ends)) {
      const id = `${engine}-${how}`.replace(/\W+/g, '-');
      clis.set(id, await app.cli(id));
      assert.deepEqual([world.files(), world.hashes()], [[`${id}.json`], 1], `${engine}, ${how}`);
      await end(id);
      assert.deepEqual([world.files(), world.hashes(), app.errors], [[], 0, []], `${engine}, ${how}`);
      assert.throws(() => world.serversOf(clis.get(id)), { code: 'ENOENT' }, 'its file is gone');
    }
    await app.crash();
  }
});

inApp('a file or a token that cannot be removed does not keep a session from ending', async (world) => {
  const app = await world.start();
  const { fs, db, mcpDir } = world;
  await app.open('claude');
  const { unlinkSync } = fs;
  const { clearControlTokenHash } = db;
  fs.unlinkSync = (file, ...rest) => {
    if (String(file).startsWith(mcpDir)) throw new Error('not allowed');
    return unlinkSync(file, ...rest);
  };
  db.clearControlTokenHash = () => {
    throw new Error('database is locked');
  };
  await app.exit('claude');
  fs.unlinkSync = unlinkSync;
  db.clearControlTokenHash = clearControlTokenHash;
  assert.equal(app.activeSessions.size, 0);
  assert.ok(app.events.some(([channel, args]) => channel === 'process-exited' && args[0] === 'claude'));
  assert.equal(app.errors.length, 2);
  // The next launch has another file: this one's could be in use, for all the app knows.
  world.index('claude');
  const cli = await app.cli('claude', { isNew: false });
  assert.equal((await world.use(cli, 'list_projects')).length, 1);
  await app.exit('claude');
  assert.deepEqual(world.files(), ['claude.json']);
});
