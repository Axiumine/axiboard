// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of session-tools-restart.test.js.

const assert = require('node:assert/strict');
const { inApp } = require('./helpers/session-tools-world');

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
  const kept = all.filter((name) => !name.startsWith('gone') && name !== 'linked.json');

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
  const withLabels = (labels) => record('t9', labels);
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
    assert.deepEqual(
      await list([...known, withLabels({ sid, launchId: 'failed-launch' })]),
      kept.filter((name) => name !== 'failed.json'),
      'the id its files have can be read',
    );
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
    ...record('t9'),
    labels: Object.defineProperty({ ...labels }, name, {
      get() {
        throw new Error(`${name} cannot be read`);
      },
    }),
  });
  assert.deepEqual(
    await clean([...known, unreadable({ launchId: 'failed-launch' }, 'sid')]),
    kept.filter((name) => name !== 'failed.json'),
  );
  assert.deepEqual(await clean([...known, unreadable({ sid: 'failed' }, 'launchId')]), all);
  assert.deepEqual(
    await clean([
      ...known,
      {
        get labels() {
          throw new Error('no labels');
        },
      },
    ]),
    all,
  );
  for (const [id, session] of [
    ['kept', {}],
    ['x', { realSessionId: 'kept' }],
    ['x', { tools: { launchId: 'kept' } }],
  ]) {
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
  const odd = (state) => ({ ...other, ...state, address: 't2', labels: { ...other.labels, sid: 'current', launchId: 'launch' } });

  // [what the record says, whether its files stay, whether the session is picked up]
  const records = [
    [{ state: 'live' }, true, true],
    [{ state: 'live', reason: null }, true, true],
    [{ state: 'live', reason: '' }, true, true],
    [{ state: 'live', reason: 'killed' }, true, false],
    [{ state: 'live', reason: 'something' }, true, false],
    ...[undefined, null, '', 'starting', 'LIVE', 'Finished', 'removed', 'killed', 'exited', 7, true, {}, ['finished']].map((state) => [{ state }, true, false]),
    [{ reason: 'killed', state: undefined }, true, false],
    [{ state: 'starting', reason: 'killed' }, true, false],
    ...['exited', 'something', 'KILLED', 7, true, {}, ['killed']].map((reason) => [{ state: 'finished', reason }, true, false]),
    [{ state: 'finished' }, false, false],
    [{ state: 'finished', reason: null }, false, false],
    [{ state: 'finished', reason: '' }, false, false],
    [{ state: 'finished', reason: 'killed' }, false, false],
  ];
  for (const [state, stays, isPickedUp] of records) {
    for (const order of [
      [other, odd(state)],
      [odd(state), other],
    ]) {
      terminals.splice(0, terminals.length, ...world.plain(order));
      assert.deepEqual(
        await start(),
        {
          files: stays ? FILES.filter((name) => name !== 'gone.json') : ['other.json'],
          adopted: isPickedUp ? ['current', 'other'] : ['other'],
          errors: 0,
        },
        JSON.stringify(state),
      );
    }
  }

  // Answers that are not a list. [the answer, how many errors are logged]
  const answers = [
    [{}, 0],
    [{ terminals: null }, 0],
    [{ terminals: 0 }, 0],
    [{ terminals: '' }, 0],
    [{ terminals: false }, 0],
    [[], 0],
    ['', 0],
    [0, 0],
    [null, 1],
    [{ terminals: {} }, 1],
    [{ terminals: 'live' }, 1],
    [{ terminals: { length: 0 } }, 1],
    [{ terminals: [null] }, 1],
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
    'it speaks another language': [
      {
        engine: 'hc',
        onCall: (msg, { fail }) => {
          if (msg.method !== 'events.subscribe') return false;
          fail('broken', 'no events');
          return true;
        },
      },
      1,
    ],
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
    'an error with a hash after a control character': (id) => JSON.stringify({ id, error: { message: `\u001b${hash}`, data: { said: [`\b${hash}`] } } }),
    'one that cannot be cleaned': (id) => `{"id":${id},"error":{"message":{"toString":1},"said":"${hash}"}}`,
    'one that cannot be parsed': (id) => `{"id":${id},"result":{"terminals":["${hash}\\u[hash]`,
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
  app.server.start = (port) => {
    seen.push(['server', world.files()]);
    return start(port);
  };
  const openings = ['claude', 'codex', 'opencode'].map((runtime) => app.open(runtime, { runtime, mcpEmulation: false }));
  app.hooks = { graph: () => seen.push(['launch', world.files()]) };
  app.release();
  for (const opening of openings) assert.equal((await opening).ok, true);
  assert.deepEqual(seen[0], ['server', []]);
  assert.deepEqual(
    seen.filter(([what]) => what === 'launch').map(([, files]) => files.includes('gone.json')),
    [false, false, false],
  );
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
