// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools at a launch: which sessions get them, and when that is decided.
const assert = require('node:assert/strict');
const { inApp } = require('./helpers/session-tools-world');

// --- Who gets the tools ---

inApp('every Claude or Codex session gets the tools, and what it gets works', async (world) => {
  const { db, CBM } = world;
  /** The servers the CLI finds in what it got, and where its token is. */
  const checkServers = ({ cli, runtime, graph, url, label }) => {
    const servers = world.serversOf(cli);
    assert.deepEqual(Object.keys(servers), [...(graph ? ['codebase-memory-mcp'] : []), 'axiboard'], label);
    if (runtime === 'claude') {
      if (graph) assert.deepEqual(servers['codebase-memory-mcp'], { type: 'stdio', command: CBM, args: ['--tool-profile=scout'] });
      const { headers, ...rest } = servers.axiboard;
      assert.deepEqual(rest, { type: 'http', url, timeout: 660000 });
      assert.match(headers.Authorization, /^Bearer [\w-]{43}$/);
      assert.equal(cli.token, 'unset', 'only in its file');
      assert.equal(cli.args.filter((arg) => arg === '--mcp-config').length, 1);
    } else {
      if (graph) assert.deepEqual(servers['codebase-memory-mcp'], { command: CBM, args: ['--tool-profile=scout'] });
      assert.deepEqual(servers.axiboard, {
        url,
        bearer_token_env_var: Object.keys(cli.tokenVars)[0],
        tool_timeout_sec: 660,
        default_tools_approval_mode: 'approve',
      });
      assert.equal(Object.keys(cli.tokenVars).length, 1);
      assert.match(Object.keys(cli.tokenVars)[0], /^AXIBOARD_MCP_TOKEN_[0-9a-f]{32}$/);
      assert.match(cli.token, /^[\w-]{43}$/);
    }
  };
  for (const graph of [false, true]) {
    world.setGraph(graph);
    const app = await world.start();
    const url = app.server.url();
    for (const runtime of ['claude', 'codex']) {
      const name = [runtime, graph ? 'graph' : 'alone'].join('-');
      world.index(`old-${name}`, runtime);
      const schedule = world.projects.createSchedule({ name, prompt: 'Scheduled work', projectId: 'p1', cli: runtime, every: 'day' }).schedule;
      const lead = await app.cli(`lead-${name}`, { runtime, projectId: 'p1', mcpEmulation: false });
      const launches = {
        'new, from the window': () => app.open(`new-${name}`, { runtime, projectId: 'p1' }),
        'resumed, from the window': () => app.open(`old-${name}`, { isNew: false, projectId: 'p1' }),
        'forked, from the window': () => app.open(`fork-${name}`, { runtime, projectId: 'p1', forkFrom: `old-${name}` }),
        'new, from the phone': () => app.phone({ mode: 'new', runtime, projectId: 'p1' }),
        'forked, from the phone': () => app.phone({ mode: 'fork', sessionId: `old-${name}`, options: { projectId: 'p1' } }),
        'resumed, from the phone': async () => {
          await app.exit(`old-${name}`);
          await app.phone({ mode: 'resume', sessionId: `old-${name}`, options: { projectId: 'p1' } });
        },
        'from a schedule': async () => {
          assert.equal((await app.read('sessionLauncher').runSchedule(schedule.id)).error, undefined);
        },
        'from another session': async () => {
          const child = await world.use(lead, 'start_session', { prompt: 'Do it', cli: runtime });
          assert.equal(child.error, undefined);
        },
      };
      for (const [what, launch] of Object.entries(launches)) {
        const label = `${name}, ${what}`;
        const count = app.started.length;
        await launch();
        assert.equal(app.started.length, count + 1, label);
        const cli = world.runCli(app.started.at(-1));
        checkServers({ cli, runtime, graph, url, label });
        assert.equal((await world.ask(cli, 'tools/list')).tools.length, 36, label);
        assert.deepEqual(
          (await world.use(cli, 'list_projects')).map((project) => project.id),
          ['p1'],
          label,
        );
        // It calls as itself.
        const id = [...app.activeSessions.keys()].at(-1);
        assert.deepEqual((await world.use(cli, 'list_sessions')).filter((session) => session.sessionId === id).length, 1, label);
      }
    }
    assert.deepEqual(app.errors, []);
    assert.equal(db.getSetting('agentSessions:port'), Number(new URL(url).port));
    for (const id of [...app.activeSessions.keys()]) await app.exit(id);
    assert.deepEqual([world.files(), world.hashes(), await world.settledLocks([])], [[], 0, []]);
    await app.crash();
  }
});

inApp('without the tools a session starts exactly as before', async (world) => {
  const { db, folders, fs, mcpDir, at, CBM, fakeCli } = world;
  const base = {
    HOME: world.home,
    ZDOTDIR: world.home,
    PATH: '/usr/bin:/bin',
    LANG: 'C',
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    TERM_PROGRAM: 'iTerm.app',
    TERM_PROGRAM_VERSION: '3.6.6',
    FORCE_COLOR: '3',
    ITERM_SESSION_ID: '1',
  };
  const withFolders = { ...base, CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' };
  const codexStart = ['-c', 'tui.notifications=true', '-c', 'tui.notification_method="osc9"', '-c', 'tui.notification_condition="always"', '-c', 'tui.terminal_title=["activity","project-name"]'];
  const quoted = (args) => [fakeCli, ...args.map((arg) => `'${arg}'`)].join(' ');
  const graphFile = at('user data', 'cbm', 'mcp-scout.json');

  /** Starts a session of each kind, and checks everything it got. */
  async function check(app, what) {
    for (const graph of [false, true]) {
      world.setGraph(graph);
      fs.rmSync(graphFile, { force: true });
      const label = `${what}, ${graph ? 'with' : 'without'} the graph`;
      const id = (kind) => `${kind}-${label.replace(/\W+/g, '-')}`;
      const labels = (kind, runtime, rest) => ({
        sid: id(kind),
        kind: 'cli',
        runtime,
        projectPath: folders.app,
        projectId: 'p1',
        launchedAs: id(kind), // the id it is launched with, by which a later /clear of it is known
        ...rest,
      });
      const addDirs = { addDirs: folders['app-api'] };

      await app.open(id('claude'), { projectId: 'p1', mcpEmulation: false, permissionMode: 'plan' });
      assert.deepEqual(
        app.inputs.at(-1),
        {
          sessionId: id('claude'),
          isNew: true,
          options: { projectId: 'p1', mcpEmulation: false, permissionMode: 'plan', ...addDirs, ...(graph && { mcpConfig: graphFile }) },
        },
        label,
      );
      assert.deepEqual(
        app.started.at(-1),
        {
          file: '/bin/sh',
          cwd: folders.app,
          env: withFolders,
          labels: labels('claude', 'claude'),
          args: ['-l', '-i', '-c', quoted([...(graph ? ['--mcp-config', graphFile] : []), '--add-dir', folders['app-api'], '--session-id', id('claude'), '--permission-mode', 'plan'])],
        },
        label,
      );
      assert.equal(fs.existsSync(graphFile), graph, label);
      if (graph) {
        assert.deepEqual(JSON.parse(fs.readFileSync(graphFile, 'utf8')), { mcpServers: { 'codebase-memory-mcp': { type: 'stdio', command: CBM, args: ['--tool-profile=scout'] } } });
      }

      // With everything that goes in the command, in its place.
      await app.open(id('ide'), { projectId: 'p1', customArgs: '--verbose', preLaunchCmd: 'env A=1' });
      const { env, args, labels: ideLabels } = app.started.at(-1);
      assert.equal(args[3], `env A=1 ${quoted([...(graph ? ['--mcp-config', graphFile] : []), '--add-dir', folders['app-api'], '--session-id', id('ide')])} --verbose --ide`, label);
      const { CLAUDE_CODE_SSE_PORT: port, ...rest } = env;
      // The IDE server's key in the bridge and its port: the next start finds it again.
      assert.match(ideLabels.ideKey, /^[0-9a-f-]{36}$/, label);
      assert.deepEqual([rest, ideLabels], [withFolders, labels('ide', 'claude', { ide: '1', ideKey: ideLabels.ideKey, idePort: port })]);
      assert.deepEqual(world.locks(), [`${port}.lock`]);
      await app.exit(id('ide'));

      await app.open(id('codex'), { projectId: 'p1', runtime: 'codex' });
      const mcpServers = [{ name: 'codebase-memory-mcp', command: CBM, args: ['--tool-profile=scout'] }];
      assert.deepEqual(
        app.inputs.at(-1),
        {
          sessionId: id('codex'),
          isNew: true,
          options: { projectId: 'p1', runtime: 'codex', ...addDirs, ...(graph && { mcpServers }) },
        },
        label,
      );
      assert.deepEqual(
        app.started.at(-1),
        {
          file: '/bin/sh',
          cwd: folders.app,
          labels: labels('codex', 'codex'),
          env: { ...withFolders, ...world.harnesses.getHarness('codex').launchEnv(id('codex')) },
          args: ['-l', '-i', '-c', quoted([...codexStart, ...(graph ? ['-c', `mcp_servers.codebase-memory-mcp.command="${CBM}"`, '-c', 'mcp_servers.codebase-memory-mcp.args=["--tool-profile=scout"]'] : [])])],
        },
        label,
      );

      // Options that came with a launch, and none at all, reach the CLI's arguments as they are.
      const own = { mcpConfig: '/theirs.json', mcpServers: [{ name: 'theirs', command: '/theirs' }], mcpEmulation: false };
      await app.open(id('own'), { folder: folders.other, ...own });
      assert.deepEqual(app.inputs.at(-1).options, own, label);
      app.results.push(await app.handlers['open-terminal'](null, id('none'), folders.other, true, undefined));
      assert.deepEqual([app.results.at(-1).ok, app.inputs.at(-1).options], [true, undefined], label);
      await app.exit(id('none'));
    }
    assert.deepEqual([world.files(), fs.existsSync(mcpDir), world.hashes(), app.errors], [[], false, 0, []], what);
    for (const open of [...app.activeSessions.keys()]) await app.exit(open);
  }

  const app = await world.start({ inherited: { AXIBOARD_MCP_TOKEN: 'inherited', [`AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`]: 'inherited' } });
  db.setSetting('global', { agentSessions: false });
  await check(app, 'off');
  db.setSetting('global', { agentSessions: true });
  for (const folder of [folders.app, folders.other]) db.setSetting(`project:${folder}`, { agentSessions: false });
  await check(app, 'off for the folders');
  for (const folder of [folders.app, folders.other]) db.deleteSetting(`project:${folder}`);
  db.deleteSetting('global');

  // The server does not run: it stopped, or could not start.
  await app.server.stop();
  await check(app, 'stopped');
  await app.crash();
  const { setSetting } = db;
  db.deleteSetting('agentSessions:port');
  db.setSetting = () => {
    throw new Error('database is locked');
  };
  const failed = await world.start();
  db.setSetting = setSetting;
  assert.equal(failed.errors.splice(0).length, 1);
  await check(failed, 'not started');
  await failed.crash();

  // On for one folder only, with the rest off.
  const last = await world.start();
  db.setSetting('global', { agentSessions: false });
  db.setSetting(`project:${folders.other}`, { agentSessions: true });
  assert.deepEqual(world.serversOf(await last.cli('off')), {});
  assert.deepEqual(Object.keys(world.serversOf(await last.cli('on', { folder: folders.other }))), ['axiboard']);
  assert.deepEqual(world.files(), ['on.json']);
});

inApp('plain terminals, OpenCode and a session that is already open get nothing', async (world) => {
  const { folders, db } = world;
  world.setGraph(true);
  const app = await world.start({ inherited: { AXIBOARD_MCP_TOKEN: 'inherited', [`AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`]: 'inherited' } });
  let waited = 0;
  app.context.countWait = () => {
    waited += 1;
  };
  app.read('sessionControlReady = { then(done) { countWait(); done(); } }');

  await app.open('terminal', { type: 'terminal', projectId: 'p1', launch: { launchedBy: 'x' } });
  await app.open('opencode', { runtime: 'opencode', projectId: 'p1' });
  assert.equal(waited, 0, 'neither waits for the server');
  assert.equal(app.inputs.length, 1, "only OpenCode's arguments are made");
  assert.deepEqual(app.inputs[0].options, { runtime: 'opencode', projectId: 'p1', addDirs: folders['app-api'] });
  for (const { env, labels } of app.started) {
    assert.equal(world.tokenVars(env).length > 0 || 'launchId' in labels, false);
  }
  assert.deepEqual([world.files(), world.hashes()], [[], 0]);

  const first = await app.cli('claude', { mcpEmulation: false });
  const codex = await app.cli('codex', { runtime: 'codex' });
  assert.equal(waited, 2);
  const before = [world.files(), world.hashOf('claude'), world.hashOf('codex'), app.started.length];
  for (const id of ['claude', 'codex', 'opencode', 'terminal']) {
    // What would be refused for a new launch does not matter.
    assert.deepEqual(world.plain(await app.open(id, { isNew: false, customArgs: 'a\nb' })), { ok: true, reattached: true, mcpActive: false, ideLost: false });
  }
  assert.deepEqual([world.files(), world.hashOf('claude'), world.hashOf('codex'), app.started.length], before);
  assert.equal(waited, 2);
  for (const cli of [first, codex]) assert.equal((await world.use(cli, 'list_projects')).length, 1);
  assert.deepEqual([app.errors, db.getMeta('terminal')?.launchedBy ?? null], [[], null]);
});

// --- When it is decided ---

inApp('a launch is decided after its last wait: the setting, the folder and the server as they are then', async (world) => {
  const { db, folders } = world;
  const app = await world.start();
  const turnOff = () => db.setSetting(`project:${folders.app}`, { agentSessions: false });
  const turnOn = () => db.deleteSetting(`project:${folders.app}`);
  let count = 0;
  for (const wait of ['envFiles', 'trust', 'ide']) {
    for (const runtime of wait === 'ide' || wait === 'trust' ? ['claude'] : ['claude', 'codex']) {
      for (const [change, undo, expected] of [
        [turnOff, turnOn, []],
        [turnOn, turnOn, ['axiboard']],
      ]) {
        if (change === turnOn) turnOff();
        app.hooks = {
          [wait]: async () => {
            await world.turn();
            change();
            await world.turn();
          },
        };
        count += 1;
        const cli = await app.cli(`s${count}`, { runtime, projectId: 'p1' });
        assert.deepEqual(Object.keys(world.serversOf(cli)), expected, `${wait}, ${runtime}`);
        undo();
      }
    }
  }
  // The server stops while the IDE server starts. It may still be closing.
  for (const stop of [
    () => {
      app.server.stop();
    },
    () => app.server.stop(),
  ]) {
    app.hooks = {};
    await app.server.start(0);
    count += 1;
    assert.deepEqual(Object.keys(world.serversOf(await app.cli(`s${count}`))), ['axiboard']);
    count += 1;
    app.hooks = { ide: stop };
    assert.deepEqual(world.serversOf(await app.cli(`s${count}`)), {});
    assert.deepEqual([world.hashOf(`s${count}`), world.files().includes(`s${count}.json`)], [null, false]);
  }
  assert.deepEqual(app.errors, []);
});

inApp('nothing can run between reading the setting and the start of the process, and the check comes first', async (world) => {
  const app = await world.start();
  const lead = await app.cli('lead');
  const all = ['open', 'check', 'settings', 'url', 'token', 'file', 'arguments', 'command', 'start'];
  const without = (...steps) => all.filter((step) => !steps.includes(step));
  const start = async (cli) => {
    assert.equal((await world.use(lead, 'start_session', { prompt: 'Do it', cli })).error, undefined);
  };
  const turnedOff = (launch) => async () => {
    world.db.setSetting('global', { agentSessions: false });
    await launch();
    world.db.deleteSetting('global');
  };
  const launches = {
    claude: [() => app.open('claude'), all],
    codex: [() => app.open('codex', { runtime: 'codex' }), all],
    // An agent's Claude start also reads whether the command guard is on, just before its arguments.
    'a child': [() => start('claude'), ['open', 'check', 'settings', 'url', 'token', 'file', 'settings', 'arguments', 'command', 'start']],
    'a Codex child': [() => start('codex'), all],
    // Its tools come from the app after the start (opencode-tools.js): only the setting is read here.
    opencode: [() => app.open('opencode', { runtime: 'opencode' }), without('url', 'token', 'file')],
    'a terminal': [() => app.open('terminal', { type: 'terminal', projectId: 'p1' }), ['open', 'start']],
    'claude, off': [turnedOff(() => app.open('claude-off', { projectId: 'p1' })), without('url', 'token', 'file')],
    'codex, off': [turnedOff(() => app.open('codex-off', { runtime: 'codex' })), without('url', 'token', 'file')],
  };
  for (const [what, [launch, expected]] of Object.entries(launches)) {
    const steps = [];
    let isOver = false;
    const step = (name) => {
      steps.push(name);
      const late = () => {
        if (!isOver) steps.push(`something else after ${name}`);
      };
      void Promise.resolve().then(late);
      process.nextTick(late);
    };
    const spied = [];
    const spy = (owner, key, name) => {
      const real = owner[key];
      spied.push(() => {
        owner[key] = real;
      });
      owner[key] = (...args) => {
        step(name);
        return Reflect.apply(real, owner, args);
      };
    };
    spy(app.context, 'findOpenSession', 'open');
    spy(app.context, 'launchedSessionError', 'check');
    spy(app.tokens, 'issue', 'token');
    spy(app.read('sessionTools.server'), 'optionsFor', 'file');
    for (const [owner, key] of [[app.context, 'effectiveSettings'], ...['folderSettings', 'server.deps'].map((owner) => [app.read(`sessionTools.${owner}`), 'settingsFor'])]) spy(owner, key, 'settings');
    app.hooks = {
      args: () => step('arguments'),
      command: () => step('command'),
      spawn: () => {
        step('start');
        isOver = true;
      },
    };
    const { url } = app.server;
    app.server.url = () => {
      step('url');
      return url();
    };
    await launch();
    app.server.url = url;
    for (const undo of spied) undo();
    assert.deepEqual(steps, expected, what);
  }
  assert.deepEqual(app.errors, []);
});

inApp('the last wait is over before anything is made, and a launch waits for the server', async (world) => {
  const { fs, path } = world;
  const seen = [];
  const look = (name) => () => {
    seen.push([name, world.files(), world.hashes()]);
  };
  const app = await world.start({ hold: true, engine: 'hc', ready: false });
  app.hooks = Object.fromEntries(['envFiles', 'trust', 'ide'].map((name) => [name, look(name)]));
  // It arrives while the app starts, when the files of the last run are still there.
  fs.mkdirSync(world.mcpDir);
  for (const name of ['ended.json', 'first.0f3c.json']) fs.writeFileSync(path.join(world.mcpDir, name), '{}');
  const opening = app.open('first', { projectId: 'p1' });
  for (let i = 0; i < 20; i += 1) await world.turn();
  assert.deepEqual([app.started, world.files(), world.hashes(), app.server.url()], [[], ['ended.json', 'first.0f3c.json'], 0, '']);

  app.release();
  assert.equal((await opening).ok, true);
  assert.deepEqual(
    seen.map(([name]) => name),
    ['envFiles', 'trust', 'ide'],
  );
  for (const [name, , hashes] of seen) assert.equal(hashes, 0, name);
  assert.deepEqual(seen.at(-1)[1], [], 'the clean-up came before its file');
  assert.deepEqual(world.files(), ['first.json']);
  assert.equal((await world.use(world.runCli(app.started[0]), 'list_projects')).length, 1);
  assert.deepEqual(app.errors, []);
});
