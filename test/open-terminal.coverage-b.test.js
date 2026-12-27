// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/open-terminal.ts, the launch of a session, over a fixture of stand-ins. This file: a terminal's startup
// files, the code graph, the account in the environment, the tools of the session, what the session is filed under.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('../testing/open-terminal-fixture');

test("a terminal sources the environment files of its project, and the project's account", async () => {
  const seen = [];
  const f = fixture({
    projects: { envFilesFor: async () => ['/p/local.sh'], claudeAccountOf: () => 'acc' },
    deps: {
      shellEnv: {
        ensureAccountFile: (dir, text) => {
          seen.push(['account', dir, text]);
          return '/wrap/account.sh';
        },
        terminalEnvLaunch: (shell, files, options) => {
          seen.push(['launch', files]);
          return { args: [...options.args, '--rcfile'], env: options.env, files };
        },
      },
    },
  });
  assert.equal((await f.launch('t1', true, { type: 'terminal', projectId: 'p' })).ok, true);
  assert.equal(seen[0][0], 'account');
  assert.match(seen[0][2], /CLAUDE_CONFIG_DIR/);
  assert.deepEqual(seen[1], ['launch', ['/p/local.sh', '/wrap/account.sh']]);
  assert.equal(f.calls.spawn.args.includes('--rcfile'), true);
  assert.match(f.calls.logs.info.join('\n'), /\[env] t1 sources \/p\/local\.sh, \/wrap\/account\.sh/);
  assert.deepEqual([f.calls.spawn.labels.kind, f.calls.spawn.labels.projectId], ['terminal', 'p']);
});

test('a terminal with only environment files, or whose startup files cannot be made, still starts', async () => {
  const onlyEnv = fixture({ projects: { envFilesFor: async () => ['/p/local.sh'] }, deps: { shellEnv: { ensureAccountFile: () => assert.fail('no account'), terminalEnvLaunch: (shell, files, options) => ({ args: options.args, env: options.env, files: [] }) } } });
  assert.equal((await onlyEnv.launch('t1', true, { type: 'terminal', projectId: 'p' })).ok, true);
  assert.deepEqual(
    onlyEnv.calls.logs.info.filter((line) => line.includes('[env]')),
    [],
    'no file was sourced: nothing to say',
  );
  const broken = fixture({
    projects: { envFilesFor: async () => ['/p/local.sh'] },
    deps: {
      shellEnv: {
        terminalEnvLaunch: () => {
          throw new Error('read only');
        },
      },
    },
  });
  assert.equal((await broken.launch('t1', true, { type: 'terminal', projectId: 'p' })).ok, true);
  assert.match(broken.calls.logs.error[0], /\[env] terminal startup files failed/);
  const failing = fixture({
    projects: {
      envFilesFor: async () => {
        throw new Error('db');
      },
    },
  });
  assert.equal((await failing.launch('t1', true, { type: 'terminal', projectId: 'p' })).ok, true);
  assert.match(failing.calls.logs.error[0], /environment files failed/);
});

test('the code graph of a project adds its servers to the options, and a failure of the launch is logged', async () => {
  const f = fixture({
    deps: {
      knowledge: {
        sessionLaunch: (...args) => {
          f.graphArgs = args;
          return { mcpConfig: '/graph.json', claudeServers: ['x'] };
        },
      },
    },
    accounts: { lastUsedIn: () => 'acc' },
  });
  await f.launch('s1', true, { projectId: 'p' });
  assert.equal(f.calls.launchInput.options.mcpConfig, '/graph.json');
  assert.equal('claudeServers' in f.calls.launchInput.options, false);
  assert.deepEqual(f.graphArgs, ['p', 'claude', '/cfg/acc.json'], 'the Claude config file of the account the session will use');
  const none = fixture({ deps: { knowledge: { sessionLaunch: () => ({ mcpServers: ['s'] }) } } });
  await none.launch('s1', true, {});
  assert.deepEqual(none.calls.launchInput.options.mcpServers, ['s']);
  const bare = fixture({ deps: { knowledge: { sessionLaunch: () => ({ mcpConfig: '/only.json' }) } } });
  await bare.launch('s1', true, null);
  assert.equal(bare.calls.launchInput.options.mcpConfig, '/only.json', 'with no options at all');
  const quiet = fixture({ deps: { knowledge: { sessionLaunch: () => ({}) } } });
  await quiet.launch('s1', true, {});
  assert.equal('mcpConfig' in quiet.calls.launchInput.options, false);
  const failing = fixture({
    deps: {
      knowledge: {
        sessionLaunch: () => {
          throw new Error('no graph');
        },
      },
    },
  });
  assert.equal((await failing.launch('s1', true, {})).ok, true);
  assert.match(failing.calls.logs.warn[0], /\[knowledge] session launch no graph/);
});

test('a shell that takes no prefix gets the account of the session in its environment', async () => {
  const noPrefix = { claudeAccountPrefix: () => '' };
  const withDir = fixture({ projects: { claudeAccountOf: () => 'acc' }, deps: { ...noPrefix, cleanPtyEnv: { PATH: '/bin', CLAUDE_CONFIG_DIR: '/old' } } });
  await withDir.launch('s1', true, { projectId: 'p' });
  assert.equal(withDir.calls.spawn.options.env.CLAUDE_CONFIG_DIR, '/acc/dir');
  const noDir = fixture({ projects: { claudeAccountOf: () => 'acc' }, accounts: { configDir: () => null }, deps: { ...noPrefix, cleanPtyEnv: { PATH: '/bin', CLAUDE_CONFIG_DIR: '/old' } } });
  await noDir.launch('s1', true, { projectId: 'p' });
  assert.equal('CLAUDE_CONFIG_DIR' in noDir.calls.spawn.options.env, false, 'the default account: the variable is taken away');
  const noAccount = fixture({ deps: { ...noPrefix, cleanPtyEnv: { PATH: '/bin', CLAUDE_CONFIG_DIR: '/old' } } });
  await noAccount.launch('s1', true, {});
  assert.equal(noAccount.calls.spawn.options.env.CLAUDE_CONFIG_DIR, '/old', 'no account chosen: the environment is left as it is');
});

const tools = (extra = {}) => ({ tools: { launchId: 'L1', tokenHash: 'H1' }, options: { toolFlag: true }, env: { TOOLS_VAR: 'v' }, token: 'secret-token', proxyBypass: '127.0.0.1', ...extra });

test('a session that is given tools gets their options, environment and token, and keeps the proxy off the loopback', async () => {
  const f = fixture({ deps: { giveTools: () => tools(), launchedSessionSettings: () => ({ hooks: 1 }), loopbackProxyPrefix: () => '', isTokenVar: (name) => name === 'OLD_TOKEN', cleanPtyEnv: { PATH: '/bin', OLD_TOKEN: 'x' } } });
  assert.equal((await f.launch('s1', true, {})).ok, true);
  assert.equal(f.calls.launchInput.options.toolFlag, true);
  assert.deepEqual(f.calls.launchInput.settings, { hooks: 1 });
  assert.equal(f.calls.spawn.options.env.TOOLS_VAR, 'v');
  assert.equal('OLD_TOKEN' in f.calls.spawn.options.env, false, 'a token of the environment goes');
  assert.equal(f.calls.spawn.token, 'secret-token');
  assert.deepEqual(
    f.calls.bypass.map((c) => c[1]),
    ['127.0.0.1'],
  );
  assert.deepEqual([f.calls.spawn.labels.launchId, f.calls.spawn.labels.tokenHash], ['L1', 'H1']);
  const prefixed = fixture({ deps: { giveTools: () => tools(), loopbackProxyPrefix: () => 'export NO_PROXY=1; ' } });
  await prefixed.launch('s1', true, {});
  assert.deepEqual(prefixed.calls.bypass, [], 'the command carries the proxy exclusions already');
  const unprovided = fixture({ deps: { giveTools: () => null } });
  await unprovided.launch('s1', true, {});
  assert.deepEqual(unprovided.calls.bypass, []);
});

test('a harness that cannot be told its id up front is stamped through its environment', async () => {
  const f = fixture({ harness: { id: 'codex', launchEnv: (id) => ({ CODEX_STAMP: id }) } });
  await f.launch('s1', true, { runtime: 'codex' });
  assert.equal(f.calls.spawn.options.env.CODEX_STAMP, 's1');
  const resumed = fixture({ harness: { id: 'codex', launchEnv: () => assert.fail('only a new session is stamped') }, deps: { getCachedSession: () => ({ runtime: 'codex' }) } });
  await resumed.launch('s1', false, {});
});

test('a session waiting for its id is known by the id it was started on, by the tag of its CLI, or by nothing', async () => {
  const started = fixture({ harness: { id: 'opencode', needsIdDetection: () => true, newSessionId: () => 'ses_new' } });
  await started.launch('s1', true, { runtime: 'opencode' });
  assert.equal(started.sessions.get('s1').pendingLaunch.tag, 'ses_new');
  const tagged = fixture({ harness: { id: 'codex', needsIdDetection: () => true, originatorTag: (id) => `axiboard_${id}` } });
  await tagged.launch('s1', true, { runtime: 'codex', forkFrom: 'parent' });
  assert.deepEqual({ ...tagged.sessions.get('s1').pendingLaunch, spawnedAt: 0 }, { tag: 'axiboard_s1', forkFrom: 'parent', projectPath: require('node:os').tmpdir(), spawnedAt: 0 });
  const untagged = fixture({ harness: { id: 'codex', needsIdDetection: () => true } });
  await untagged.launch('s1', true, { runtime: 'codex' });
  assert.equal(untagged.sessions.get('s1').pendingLaunch.tag, null);
  const plain = fixture();
  await plain.launch('s1', true, {});
  assert.equal(plain.sessions.get('s1').pendingLaunch, null);
});

test('a session started from a project is filed there, with the plan item it came from', async () => {
  const f = fixture({ projects: { recordLaunchAssignment: () => ({ projectId: 'p9', trackId: 't1' }) } });
  await f.launch('s1', true, { projectId: 'p', planItem: { itemText: 'Write it', file: 'plan.md' } });
  assert.deepEqual([f.sessions.get('s1').projectId, f.sessions.get('s1').trackId], ['p9', 't1']);
  assert.deepEqual(f.calls.link, [['p9', { kind: 'plan.md', itemText: 'Write it', sessionId: 's1', linkKind: 'started' }]]);
  const noItem = fixture({ projects: { recordLaunchAssignment: () => ({ projectId: 'p9', trackId: null }) } });
  await noItem.launch('s1', true, { projectId: 'p', planItem: {} });
  assert.deepEqual(noItem.calls.link, []);
  const unassigned = fixture({ projects: { recordLaunchAssignment: () => null } });
  await unassigned.launch('s1', true, { projectId: 'p' });
  assert.equal(unassigned.sessions.get('s1').projectId, 'p', 'the options say which project it is for');
  const failing = fixture({
    projects: {
      recordLaunchAssignment: () => {
        throw new Error('db locked');
      },
    },
  });
  assert.equal((await failing.launch('s1', true, { projectId: 'p' })).ok, true);
  assert.match(failing.calls.logs.error[0], /could not record launch assignment/);
});

test("a schedule's run is remembered, a failure is logged, and a resumed project session is found by its assignment", async () => {
  const f = fixture();
  await f.launch('s1', true, { scheduleId: 'sch1' });
  assert.deepEqual(f.calls.schedule, [['sch1', 's1']]);
  const failing = fixture({
    projects: {
      recordScheduleRun: () => {
        throw new Error('no table');
      },
    },
  });
  await failing.launch('s1', true, { scheduleId: 'sch1' });
  assert.match(failing.calls.logs.error[0], /\[schedule] could not record the run/);
  const resumed = fixture({ deps: { getCachedSession: () => ({ runtime: 'claude' }), getMeta: () => ({ projectId: 'known', trackId: 'tk' }) } });
  await resumed.launch('s1', false, {});
  assert.deepEqual([resumed.sessions.get('s1').projectId, resumed.sessions.get('s1').trackId], ['known', 'tk']);
  const noTrack = fixture({ deps: { getCachedSession: () => ({ runtime: 'claude' }), getMeta: () => ({ projectId: 'known' }) } });
  await noTrack.launch('s1', false, {});
  assert.equal(noTrack.sessions.get('s1').trackId, null);
});

test('what a session must have goes after the arguments of its folder, which could take it away', async () => {
  const seen = [];
  const f = fixture({
    deps: {
      launchedSessionSettings: () => 'the guard',
      guardAgain: (...given) => {
        seen.push(given);
        return ' --settings guard';
      },
    },
  });
  const options = { customArgs: "--settings '{}'" };
  await f.launch('s1', true, options);
  assert.match(f.calls.spawn.args.join(' '), / --settings '\{}' --settings guard/);
  assert.deepEqual(
    seen.map(([, , id, settings]) => [id, settings]),
    [['s1', 'the guard']],
  );
});
