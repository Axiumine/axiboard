// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools and the environment of a session: tokens only where the CLI finds them, nothing leaks, the
// server starts again, and a session that another one starts.
const assert = require('node:assert/strict');
const { inApp } = require('./helpers/session-tools-world');

// --- The environment ---

inApp("no session gets another one's token, whoever set it, and a session's own wins", async (world) => {
  const { db } = world;
  const theirs = 'T'.repeat(43);
  // The old name, random ones, and others that start the same, in any case.
  const set = (digit) => {
    const random = `AXIBOARD_MCP_TOKEN_${digit.repeat(32)}`;
    return Object.fromEntries(['AXIBOARD_MCP_TOKEN', 'Axiboard_Mcp_Token', random, random.toLowerCase(), `axiboard_mcp_token${digit}`].map((name) => [name, theirs]));
  };
  const app = await world.start({ inherited: { ...set('1'), USER_VALUE: 'kept' } });
  const { launchContext } = app.context.projects;
  app.context.projects.launchContext = (...args) => {
    const found = launchContext(...args);
    return found && { ...found, env: { ...found.env, ...set('2'), PROJECT_VALUE: 'kept' } };
  };
  const { getHarness } = app.context;
  app.context.getHarness = (id) => ({ ...getHarness(id), launchEnv: () => ({ ...set('3'), HARNESS_VALUE: 'kept' }) });

  const tokensExpected = (kind, on) => (kind === 'codex' && on ? 1 : 0);
  for (const on of [true, false]) {
    db.setSetting('global', { agentSessions: on });
    for (const [kind, options] of Object.entries({
      claude: {},
      codex: { runtime: 'codex' },
      opencode: { runtime: 'opencode' },
      terminal: { type: 'terminal' },
    })) {
      const label = `${kind}, ${on ? 'on' : 'off'}`;
      assert.equal((await app.open(label.replace(/\W+/g, '-'), { projectId: 'p1', ...options })).ok, true, label);
      const { env } = app.started.at(-1);
      assert.equal(JSON.stringify(app.started.at(-1)).includes(theirs), false, label);
      const names = world.tokenVars(env);
      assert.equal(names.length, tokensExpected(kind, on), label);
      if (names.length) {
        assert.match(names[0], /^AXIBOARD_MCP_TOKEN_[0-9a-f]{32}$/);
        assert.equal(app.tokens.resolve(env[names[0]]), label.replace(/\W+/g, '-'));
        assert.equal(world.serversOf(world.runCli(app.started.at(-1))).axiboard.bearer_token_env_var, names[0]);
      }
      assert.equal(env.USER_VALUE, 'kept', label);
      if (kind !== 'terminal') assert.deepEqual([env.PROJECT_VALUE, env.HARNESS_VALUE], ['kept', 'kept'], label);
    }
  }
  assert.deepEqual(app.errors, []);
});

inApp('each Codex launch has its token in a variable with a new name, which is kept nowhere', async (world) => {
  const { db } = world;
  const names = [];
  for (const engine of ['inside', 'hc']) {
    const app = await world.start({ engine });
    const launch = async (id, options = {}) => {
      const cli = await app.cli(id, { runtime: 'codex', ...options });
      const { env } = app.started.at(-1);
      const [name, ...more] = world.tokenVars(env);
      assert.deepEqual([more, cli.tokenVars], [[], { [name]: env[name] }]);
      assert.match(name, /^AXIBOARD_MCP_TOKEN_[0-9a-f]{32}$/);
      assert.equal(app.tokens.resolve(env[name]), id);
      assert.equal(world.serversOf(cli).axiboard.bearer_token_env_var, name);
      assert.deepEqual(
        cli.args.filter((arg) => /axiboard_mcp_token/i.test(arg)),
        [`mcp_servers.axiboard.bearer_token_env_var="${name}"`],
      );
      assert.equal((await world.use(cli, 'list_projects')).length, 1);
      names.push(name);
    };
    await launch(`${engine}-one`);
    await launch(`${engine}-two`);
    const resumed = `${engine}-resumed`;
    world.index(resumed, 'codex');
    for (let i = 0; i < 2; i += 1) {
      await launch(resumed, { isNew: false });
      await app.exit(resumed);
    }
    await launch(`${engine}-fork`, { forkFrom: resumed });
    // A failed start quotes it, in the app's own error too.
    app.hooks = {
      spawn(_file, args, options) {
        throw new Error(JSON.stringify([args, options]));
      },
    };
    const failed = await app.open(`${engine}-failed`, { runtime: 'codex' });
    app.hooks = {};
    assert.match(failed.error, /AXIBOARD_MCP_TOKEN_\[name]/);
    assert.doesNotMatch(failed.error, /AXIBOARD_MCP_TOKEN_[0-9a-f]{32}/i);

    const kept = JSON.stringify([app.events, app.logged, app.results, app.sent, world.terminals, [...db.getAllMeta()], db.getAllCached?.()]);
    for (const name of names) {
      assert.equal(kept.includes(name), false, name);
      assert.deepEqual(world.filesWith(name), [], name);
      if (engine === 'hc') assert.ok(app.core.calls.filter((call) => JSON.stringify(call).includes(name)).every((call) => call.method === 'terminal.run'));
    }
    for (const id of [...app.activeSessions.keys()]) await app.exit(id);
    await app.crash();
    world.terminals.length = 0;
  }
  assert.deepEqual([names.length, new Set(names).size], [10, 10]);
});

inApp('whatever herdr-core says, at the start or later, no token or its variable is shown or logged', async (world) => {
  const { terminals } = world;
  const requests = []; // as they came, with their environment
  const secrets = new Set();
  let fails = null;
  const onCall = (msg, { core }) => {
    if (msg.method === 'terminal.run') {
      requests.push(structuredClone(msg.params));
      for (const name of world.tokenVars(msg.params.env)) secrets.add(name).add(msg.params.env[name]);
      if (msg.params.labels.launchId) secrets.add(world.fileToken(`${msg.params.labels.launchId}.json`));
    }
    if (msg.method !== fails) return false;
    // Everything it knows: as objects and as text. While the app knows a token, also right before a hash.
    const own = [...secrets].filter((value) => !value.toUpperCase().startsWith('AXIBOARD_MCP_TOKEN'));
    const said = fails === 'terminal.run' ? own.map((token) => `\u001b${token}${'d4'.repeat(32)}`) : [...secrets];
    const quoted = [...secrets].map((secret) => `"${secret}"`).join(' ');
    core.toEngine.write(
      world.frame({
        jsonrpc: '2.0',
        id: msg.id,
        error: {
          code: -32000,
          message: `refused: ${JSON.stringify({ requests, terminals })} ${quoted}`,
          data: { kind: 'broken', requests, said },
        },
      }),
    );
    return true;
  };
  const { inspect } = require('node:util');
  const check = (app, what, count) => {
    const shown = inspect([app.events, app.logged, app.errors, app.results, app.sent], { depth: null, maxArrayLength: null, maxStringLength: null });
    assert.equal(secrets.size, count, what);
    for (const secret of secrets) assert.equal(shown.includes(secret) || shown.includes(secret.slice(0, 38)), false, `${what}: a secret is shown`);
    return shown;
  };
  // Claude's token is one secret, and Codex's are two: with its variable's name.
  let app = await world.start({ engine: 'hc', onCall });
  for (const runtime of ['claude', 'codex']) await app.open(`kept-${runtime}`, { runtime });
  check(app, 'started', 3);

  let count = 3;
  for (const method of ['terminal.run', 'terminal.attach']) {
    fails = method;
    await app.open(`failed-${method}`, { runtime: 'codex' });
    await world.until(() => !app.activeSessions.has(`failed-${method}`), 'it fails');
    count += 2;
    const shown = check(app, method, count);
    assert.ok(shown.includes('could not start this terminal in herdr-core: refused: ') && shown.includes('AXIBOARD_MCP_TOKEN_[name]') && shown.includes('[token]'), method);
  }
  // Later, in the same app: errors of calls that the app makes, or that are only passed on.
  for (const method of ['terminal.label', 'terminal.kill', 'terminal.list']) {
    fails = method;
    const error = await world.within(app.engine._call(method, { terminal: 't1', labels: {} }), method).then(
      () => null,
      (err) => err,
    );
    const text = inspect(error, { depth: null, showHidden: true });
    for (const secret of secrets) assert.equal(text.includes(secret), false, method);
    assert.match(text, /\[token]/);
  }
  fails = null;
  await app.crash();

  // After a restart the app knows no token's value. It logs these errors.
  for (const [method, logged] of [
    ['terminal.list', /could not list kept sessions/],
    ['terminal.attach', /could not pick up/],
  ]) {
    fails = method;
    app = await world.start({ engine: 'hc', onCall });
    const shown = check(app, `${method} after a restart`, count);
    assert.ok(app.errors.length > 0 && app.errors.every((text) => logged.test(text)), app.errors.join('\n').slice(0, 300));
    assert.match(shown, /diagnostic withheld/);
    app.errors.length = 0;
    await app.crash();
  }
  fails = null;
  app = await world.start({ engine: 'hc', onCall });
  assert.ok(app.activeSessions.has('kept-codex') && app.activeSessions.has('kept-claude'));
});

// --- The server starts again ---

inApp('what a CLI got works again when the app is back on the same port, and not when the port changed', async (world) => {
  let app = await world.start({ engine: 'hc' });
  const url = app.server.url();
  const clis = [await app.cli('claude'), await app.cli('codex', { runtime: 'codex' })];
  app.changeId('claude', 'branched');
  for (let i = 0; i < 2; i += 1) {
    await app.quit();
    for (const cli of clis) await assert.rejects(world.ask(cli, 'tools/list'));
    app = await world.start({ engine: 'hc' });
    assert.equal(app.server.url(), url);
    for (const cli of clis) {
      assert.equal((await world.ask(cli, 'tools/list')).tools.length, 36);
      assert.equal((await world.use(cli, 'list_projects')).length, 1);
    }
  }
  await app.quit();

  const taken = require('node:net').createServer((socket) => socket.destroy());
  await new Promise((resolve) => {
    taken.listen(Number(new URL(url).port), '127.0.0.1', resolve);
  });
  try {
    app = await world.start({ engine: 'hc' });
    assert.notEqual(app.server.url(), url);
    assert.deepEqual([world.files(), world.hashes()], [['claude.json'], 0], 'the file is still in use, its token is not');
    for (const id of ['branched', 'codex']) await app.exit(id);
    assert.deepEqual([world.files(), app.errors], [[], []]);
  } finally {
    taken.close();
  }
});

// --- A session that another one starts, and the user's own ---

inApp("a session that another one starts gets what the user's own start in the same folder gets: the same arguments, environment and files", async (world) => {
  const { db, folders, fs, path, mcpDir } = world;
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  // Everything a project's files can bring to a CLI, and its environment files.
  put(path.join(folders.app, '.claude', 'settings.json'), JSON.stringify({ permissions: { deny: ['Read(/top/**)'] }, hooks: { SessionStart: [] } }));
  put(path.join(folders.app, '.claude', 'settings.local.json'), '{ damaged');
  put(path.join(folders.app, 'CLAUDE.md'), '# Notes\n');
  put(path.join(folders.app, '.codex', 'config.toml'), '');
  put(path.join(folders.app, 'opencode.json'), '{}');
  put(path.join(folders.app, '.opencode', 'plugin', 'x.js'), '');
  for (const folder of [folders.app, folders['app-api']]) put(path.join(folder, 'local.sh'), 'PROJECT_VALUE=1\n');
  db.setSetting(`project:${folders.app}`, { permissionMode: 'acceptEdits', codexSandbox: 'workspace-write', worktree: true, addDirs: '/Users/demo/docs' });
  // Each start as text, without what is new in every start: ids, tokens and their variables, hashes.
  const same = (text) =>
    text
      .replace(/AXIBOARD_MCP_TOKEN_[0-9a-f]{32}/g, '<token variable>')
      .replace(/axiboard_[0-9a-f]{32}/g, 'axiboard_<id>') // Codex's tag: its session's id without dashes
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
      .replace(/ses_[0-9A-Za-z]{26}/g, '<OpenCode id>')
      .replace(/(?<![\w-])[\w-]{43}(?![\w-])/g, '<token>')
      .replace(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g, '<hash>');
  const startOf = (app, id) => {
    const { file, args, cwd, env, labels } = app.started.at(-1);
    // But for who started it, and which options a client's form showed (agentShown: read for a session of an agent, never given to a CLI).
    const options = Object.fromEntries(Object.entries(app.inputs.at(-1).options).filter(([key]) => !['launch', 'origin', 'renewTrust', 'agentShown'].includes(key)));
    const mcpFile = path.join(mcpDir, `${id}.json`);
    return same(
      JSON.stringify({
        file,
        args,
        cwd,
        env,
        labels,
        options,
        cli: world.runCli(app.started.at(-1)).args,
        mcpFile: fs.existsSync(mcpFile) ? fs.readFileSync(mcpFile, 'utf8') : null,
      }),
    );
  };
  let compared = 0;
  for (const shell of ['/bin/sh', '/bin/zsh']) {
    if (!fs.existsSync(shell)) continue;
    const app = await world.start({ shell, inherited: { CLAUDE_CODE_DISABLE_FILE_MENTIONS: '0' } });
    const lead = await app.cli(`lead-${path.basename(shell)}`, { projectId: 'p1', mcpEmulation: false });
    for (const cli of ['claude', 'codex', 'opencode']) {
      const child = await world.use(lead, 'start_session', { prompt: 'Do it', cli });
      assert.equal(child.error, undefined, cli);
      const byAgent = startOf(app, child.sessionId);
      // The user's own start from a phone, with the folder's options as an agent's start takes them, and the same prompt.
      const options = app.read(`require('./public/session-config').resolveOptions('${cli}', effectiveSettings(${JSON.stringify(folders.app)}), {})`);
      const own = await app.phone({ mode: 'new', runtime: cli, projectId: 'p1', initialPrompt: 'Task:\nDo it', options });
      assert.equal(startOf(app, own), byAgent, `${shell}, ${cli}`);
      // As the user's: the project's environment files, and nothing the protection gave.
      assert.ok(byAgent.includes('local.sh'), cli);
      assert.doesNotMatch(byAgent, /--setting-sources|--settings|--disable|projects=|--append-system-prompt|export CLAUDE_CODE/, cli);
      assert.equal(app.started.at(-2).env.CLAUDE_CODE_DISABLE_FILE_MENTIONS, '0', "the user's own value");
      assert.ok(byAgent.includes('Task:\\nDo it'), "the agent's prompt, after its Task line");
      compared += 1;
    }
    assert.deepEqual(app.errors, []);
    await app.crash();
  }
  assert.ok(compared >= 3);
});

inApp("only an agent's start can have the app's --settings: not the window, the phone or a schedule, whatever their options say", async (world) => {
  const { folders, db } = world;
  const app = await world.start();
  const keys = { launch: { launchedBy: 'x', squadId: 'y', squadName: 'z' }, settings: { hooks: { PreToolUse: [] } } };
  const without = (label) => {
    assert.equal(Object.hasOwn(app.inputs.at(-1), 'settings'), false, label);
    assert.equal(app.started.at(-1).args.at(-1).includes('--settings'), false, label);
  };
  await app.open('window', { projectId: 'p1', ...keys });
  without('window');
  await app.phone({ mode: 'new', runtime: 'claude', projectId: 'p1', options: keys });
  without('phone');
  db.setSetting(`project:${folders.app}`, keys);
  const schedule = world.projects.createSchedule({ name: 'claude', prompt: 'Scheduled', projectId: 'p1', cli: 'claude', every: 'day' }).schedule;
  assert.equal((await app.read('sessionLauncher').runSchedule(schedule.id)).error, undefined);
  without('schedule');
  // An agent's start asks for them, and gets none while no hook is given.
  const lead = await app.cli('lead', { projectId: 'p1', mcpEmulation: false });
  const asked = [];
  const { launchedClaudeSettings } = app.context;
  app.context.launchedClaudeSettings = (...args) => {
    asked.push(args);
    return launchedClaudeSettings(...args);
  };
  assert.equal((await world.use(lead, 'start_session', { prompt: 'Do it' })).error, undefined);
  assert.deepEqual(asked, [[]]);
  without('agent');
  assert.deepEqual(app.errors, []);
});

inApp('with the command guard on, a Claude session that another one starts gets its hook in --settings and nothing else; Codex and OpenCode get none', async (world) => {
  const { db, fs, path, mcpDir, spawnSync } = world;
  const room = { agentSessionsMaxChildren: 10 }; // for the eight starts of one lead
  db.setSetting('global', room);
  const app = await world.start();
  const lead = await app.cli('lead', { projectId: 'p1', mcpEmulation: false });
  // Each start without what is new in every start: ids, tokens and their variables, hashes.
  const same = (value) =>
    JSON.stringify(value)
      .replace(/AXIBOARD_MCP_TOKEN_[0-9a-f]{32}/g, '<token variable>')
      .replace(/axiboard_[0-9a-f]{32}/g, 'axiboard_<id>') // Codex's tag: its session's id without dashes
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
      .replace(/ses_[0-9A-Za-z]{26}/g, '<OpenCode id>')
      .replace(/(?<![\w-])[\w-]{43}(?![\w-])/g, '<token>')
      .replace(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g, '<hash>');
  const start = async (cli) => {
    const child = await world.use(lead, 'start_session', { prompt: 'Do it', cli });
    assert.equal(child.error, undefined, cli);
    const { file, cwd, env, labels } = app.started.at(-1);
    const options = { ...app.inputs.at(-1).options };
    delete options.launch; // which session started it
    return { input: { ...app.inputs.at(-1), options }, cli: world.runCli(app.started.at(-1)).args, file, cwd, env, labels };
  };

  // Off, as by default: the starts that the guard leaves as they are.
  const off = {};
  for (const cli of ['claude', 'codex', 'opencode']) off[cli] = await start(cli);
  assert.deepEqual(
    world.files().filter((name) => !name.endsWith('.json')),
    [],
    'no rules file while the guard is off',
  );

  db.setSetting('global', { ...room, agentSessionsGuard: true, agentSessionsForbid: 'example +command' });
  const claude = await start('claude');
  const rules = path.join(mcpDir, 'forbid.txt');
  assert.equal(fs.readFileSync(rules, 'utf8'), 'example +command', 'the rules of the setting');
  const settings = JSON.parse(claude.cli[claude.cli.indexOf('--settings') + 1]);
  const [
    {
      matcher,
      hooks: [hook],
    },
  ] = settings.hooks.PreToolUse;
  assert.equal(matcher, 'Bash|PowerShell');
  assert.equal(hook.command, `ELECTRON_RUN_AS_NODE=1 "${process.execPath}" "${path.join(process.cwd(), 'agent-guard.js')}" "${rules}"`);
  assert.deepEqual(claude.input.settings, settings);
  // Apart from it, the same start as with the guard off.
  const input = { ...claude.input };
  delete input.settings;
  const args = claude.cli.filter((_arg, i) => i !== claude.cli.indexOf('--settings') && i !== claude.cli.indexOf('--settings') + 1);
  assert.equal(same({ ...claude, input, cli: args }), same(off.claude));
  // Its hook, as Claude runs it: the app's own program as Node, the rules of the file.
  const ask = (command) =>
    spawnSync('/bin/sh', ['-c', settings.hooks.PreToolUse[0].hooks[0].command], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
      encoding: 'utf8',
      timeout: 10_000,
      killSignal: 'SIGKILL',
    });
  const held = ask('example command');
  assert.equal(held.status, 0, held.stderr);
  assert.equal(JSON.parse(held.stdout).hookSpecificOutput.permissionDecisionReason, 'Axiboard holds this command in sessions started by sessions: example +command');
  assert.deepEqual([ask('git status').stdout, ask('git status').status], ['', 0]);

  for (const cli of ['codex', 'opencode']) {
    const started = await start(cli);
    assert.equal(Object.hasOwn(started.input, 'settings'), false, cli);
    assert.equal(same(started), same(off[cli]), `${cli}: no hook, nothing else`);
  }
  // Empty rules: the built-in list.
  db.setSetting('global', { ...room, agentSessionsGuard: true, agentSessionsForbid: '' });
  await start('claude');
  assert.equal(fs.readFileSync(rules, 'utf8'), require(require(path.join(process.cwd(), 'testing', 'paths.js')).file('agent-forbid')).DEFAULT_RULES);
  assert.deepEqual(app.errors, []);
});
