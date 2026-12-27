// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-args.ts: the command, the permission rules and the environment of a judge run on OpenCode.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { agentPermission, builderConfig, builderEnv, builderRules, judgeRules, modelProblem, opencodeArgs, opencodeConfig, opencodeEnv } = require(srcPaths.file('factory/opencode-args'));

const CLEAN = { links: [], secrets: [], tooBig: false };
const RUN = { model: 'openrouter/z-ai/glm-5.3:free', sessionId: 'ses_abc', dbFile: '/scratch/opencode.db', dir: '/scratch' };

test('the command: a private server, JSON events, the model and the session, no prompt (it goes to stdin)', () => {
  assert.deepEqual(opencodeArgs(RUN), ['run', '--standalone', '--format', 'json', '--archived', '--title', 'factory stage', '--agent', 'build', '-m', 'openrouter/z-ai/glm-5.3:free', '--session', 'ses_abc']);
});

test('a model is an OpenRouter id, with a variant at most; nothing that could be taken for a flag or another provider', () => {
  for (const good of ['openrouter/z-ai/glm-5.3:free', 'openrouter/~anthropic/claude-haiku-latest', 'openrouter/mistralai/mistral-5-flash#high', 'openrouter/a/b']) {
    assert.equal(modelProblem(good), null, good);
  }
  assert.equal(modelProblem(''), 'Choose a model for OpenCode in the factory settings.');
  for (const bad of ['--model', 'anthropic/claude', 'openrouter/', 'openrouter/-x', 'openrouter/a b', 'openrouter/a;b', 'opencode/big-pickle']) {
    assert.match(modelProblem(bad), /runs only OpenRouter models/, bad);
  }
  assert.match(modelProblem(`x${'y'.repeat(200)}`), /^OpenCode runs only OpenRouter models \(openrouter\/<id>\), not "xyyy/);
});

test('the rules start by denying everything, then allow only reading, in the order OpenCode applies them (the last match wins)', () => {
  const rules = judgeRules(['/jobs/j1', 'C:\\jobs\\j2\\'], CLEAN);
  assert.deepEqual(rules.slice(0, 6), [
    { action: '*', resource: '*', effect: 'deny' },
    { action: 'read', resource: '*', effect: 'allow' },
    { action: 'glob', resource: '*', effect: 'allow' },
    { action: 'grep', resource: '*', effect: 'allow' },
    { action: 'external_directory', resource: '/jobs/j1/**', effect: 'allow' },
    { action: 'external_directory', resource: 'C:/jobs/j2/**', effect: 'allow' },
  ]);
  const last = rules.at(-1);
  assert.deepEqual(last, { action: 'read', resource: '*credentials.json', effect: 'deny' });
  const denyAll = rules.findIndex((rule) => rule.action === '*');
  assert.equal(denyAll, 0);
  const effects = new Set(rules.filter((rule) => rule.effect === 'allow').map((rule) => rule.action));
  assert.deepEqual([...effects].sort(), ['external_directory', 'glob', 'grep', 'read']);
  assert.ok(!rules.some((rule) => ['edit', 'write', 'shell', 'bash', 'webfetch', 'task'].includes(rule.action) && rule.effect === 'allow'));
});

test('secret files are denied for reading after the reading is allowed, so the deny wins', () => {
  const rules = judgeRules([], CLEAN);
  const allowRead = rules.findIndex((rule) => rule.action === 'read' && rule.effect === 'allow');
  for (const pattern of ['*.env', '*.env.*', '*.pem', '*id_rsa', '*.npmrc']) {
    const at = rules.findIndex((rule) => rule.action === 'read' && rule.resource === pattern && rule.effect === 'deny');
    assert.ok(at > allowRead, pattern);
  }
});

test('a link that leaves the folder is denied by its own path and by what is under it', () => {
  const rules = judgeRules([], { ...CLEAN, links: ['link.txt', 'sub/dir'] });
  for (const resource of ['link.txt', 'link.txt/*', 'sub/dir', 'sub/dir/*']) {
    assert.ok(
      rules.some((rule) => rule.action === 'read' && rule.resource === resource && rule.effect === 'deny'),
      resource,
    );
  }
});

test('with a secret-like file in the folder, grep is left off: it has no path to match a rule against', () => {
  const rules = judgeRules([], { ...CLEAN, secrets: ['.env'] });
  assert.ok(!rules.some((rule) => rule.action === 'grep'));
  assert.ok(rules.some((rule) => rule.action === 'glob'));
});

test('the config text is the rules twice (the top level and the agent that runs) and the snapshots off: no key, no provider, no model', () => {
  const config = JSON.parse(opencodeConfig(['/jobs/j1'], CLEAN));
  assert.deepEqual(Object.keys(config), ['permissions', 'agent', 'snapshot']);
  assert.deepEqual(config.permissions, judgeRules(['/jobs/j1'], CLEAN));
  assert.deepEqual(Object.keys(config.agent), ['build']);
  assert.deepEqual(config.agent.build, { permission: agentPermission(judgeRules(['/jobs/j1'], CLEAN)) });
  assert.equal(config.snapshot, false);
});

test('the rules of the agent: everything denied first, then each action with its own patterns in the same order', () => {
  const rules = judgeRules(['/jobs/j1'], { ...CLEAN, links: ['link.txt'] });
  const permission = agentPermission(rules);
  assert.equal(Object.keys(permission)[0], '*');
  assert.equal(permission['*'], 'deny');
  assert.equal(permission.glob, 'allow');
  assert.equal(permission.grep, 'allow');
  assert.deepEqual(permission.external_directory, { '/jobs/j1/**': 'allow' });
  const read = Object.entries(permission.read);
  assert.deepEqual(read.slice(0, 2), [
    ['*', 'allow'],
    ['link.txt', 'deny'],
  ]);
  assert.deepEqual(read.at(-1), ['*credentials.json', 'deny']);
  assert.equal(permission.shell, undefined);
  assert.equal(permission.edit, undefined);
});

test('a rule that is the whole of an action (any resource) is a plain word; a later rule of the same action decides', () => {
  assert.deepEqual(
    agentPermission([
      { action: '*', resource: '*', effect: 'deny' },
      { action: 'read', resource: '*', effect: 'allow' },
      { action: 'read', resource: 'a', effect: 'deny' },
      { action: 'read', resource: '*', effect: 'deny' },
    ]),
    { '*': 'deny', read: { a: 'deny', '*': 'deny' } },
  );
});

test("the environment: the app's own without any credential, plus the config, a database of the run, the project config off and the key", () => {
  const base = {
    PATH: '/bin',
    HOME: '/home/u',
    GH_TOKEN: 'a',
    GITHUB_PAT: 'b',
    ANTHROPIC_API_KEY: 'c',
    MY_SECRET: 'd',
    DB_PASSWORD: 'e',
    AWS_CREDENTIAL_FILE: 'f',
    OPENCODE_CONFIG_CONTENT: '{"x":1}',
    OPENCODE_DB: '/user/db',
    OPENROUTER_API_KEY: 'old',
    LANG: 'en_US.UTF-8',
  };
  const env = opencodeEnv(base, RUN, '{"permissions":[]}', 'sk-or-v1-KEY');
  assert.deepEqual(env, {
    PATH: '/bin',
    HOME: '/home/u',
    LANG: 'en_US.UTF-8',
    OPENCODE_CONFIG_CONTENT: '{"permissions":[]}',
    OPENCODE_DB: '/scratch/opencode.db',
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    XDG_CONFIG_HOME: '/scratch/config',
    XDG_DATA_HOME: '/scratch/data',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENROUTER_API_KEY: 'sk-or-v1-KEY',
  });
  assert.equal(base.GH_TOKEN, 'a');
});

const NOTHING = { links: [], secrets: [], tooBig: false };
const effectOf = (rules, action, resource) => {
  const matches = (pattern, text) => {
    const [head, ...rest] = pattern.split('*');
    if (rest.length === 0) return text === head;
    const tail = rest.pop();
    if (!text.startsWith(head) || !text.endsWith(tail) || text.length < head.length + tail.length) return false;
    let at = head.length;
    for (const part of rest) {
      const found = text.indexOf(part, at);
      if (found === -1) return false;
      at = found + part.length;
    }
    return at <= text.length - tail.length;
  };
  return rules.filter((rule) => (rule.action === '*' || rule.action === action) && matches(rule.resource, resource)).at(-1).effect;
};

test('a builder reads, searches, edits and runs in its worktree, reads the job folder, and has no other tool', () => {
  const rules = builderRules(['/data/factory/jobs/p1/j1'], NOTHING);
  for (const [action, resource] of [
    ['read', 'src/a.js'],
    ['glob', 'src/*'],
    ['grep', 'word'],
    ['edit', 'src/a.js'],
    ['shell', 'node --test'],
    ['shell', 'git commit -m "fix: x"'],
    ['external_directory', '/data/factory/jobs/p1/j1/spec.md'],
  ]) {
    assert.equal(effectOf(rules, action, resource), 'allow', `${action} ${resource}`);
  }
  for (const action of ['webfetch', 'websearch', 'subagent', 'execute', 'question']) assert.equal(effectOf(rules, action, 'x'), 'deny', action);
  assert.equal(effectOf(rules, 'external_directory', '/etc/hosts'), 'deny');
});

test('a builder may not push, call gh or change remotes or the git config, however the command is wrapped', () => {
  const rules = builderRules([], NOTHING);
  const denied = [
    'git push',
    'git push origin HEAD',
    'git  push',
    'git -C . push',
    'git --git-dir=.git push',
    'git -c a=b push',
    'sh -c "git push"',
    "bash -c 'gh pr merge'",
    'bash -c "gh pr merge"',
    'env git push',
    'command git push',
    '/usr/bin/git push',
    'gh',
    'gh pr create',
    '/opt/bin/gh pr create',
    'env gh pr create',
    'git send-pack x',
    'git remote add o u',
    'git config a b',
    'ssh host',
    '/usr/bin/ssh host',
    'sh -c "ssh host"',
  ];
  for (const command of denied) assert.equal(effectOf(rules, 'shell', command), 'deny', command);
  for (const command of ['git status', 'git add -A', 'npm test', 'echo high five', 'ls']) assert.equal(effectOf(rules, 'shell', command), 'allow', command);
});

test('a builder may not edit git data, the folders of the checks and agents, the job folder, secrets-like reads or links that leave', () => {
  const rules = builderRules(['C:\\jobs\\j1'], { links: ['link'], secrets: ['.env'], tooBig: false });
  for (const file of ['.git', '.git/config', '.github/ci.yml', '.githooks/pre-push', '.claude/settings.json', '.codex/x', 'C:/jobs/j1/spec.md', 'link', 'link/a']) {
    assert.equal(effectOf(rules, 'edit', file), 'deny', file);
  }
  for (const file of ['.env', 'a/.env.local', 'id_rsa', 'link', 'link/a']) assert.equal(effectOf(rules, 'read', file), 'deny', file);
});

test('a builder may not remove a worktree: OpenCode asks for an edit of its folder, the own one or one by its absolute path', () => {
  const rules = builderRules(['/job'], NOTHING);
  for (const folder of ['.', '/work/other', 'C:/work/other']) assert.equal(effectOf(rules, 'edit', folder), 'deny', folder);
  assert.equal(effectOf(rules, 'edit', '.eslintrc.json'), 'allow');
});

test('the config of a builder has its rules twice and sends OpenRouter to the given address; a judge keeps no such address', () => {
  const config = JSON.parse(builderConfig(['/job'], NOTHING, 'http://127.0.0.1:9/t/v1'));
  const rules = builderRules(['/job'], NOTHING);
  assert.deepEqual(config.permissions, rules);
  assert.deepEqual(config.agent.build.permission, agentPermission(rules));
  assert.deepEqual(config.providers, { openrouter: { settings: { baseURL: 'http://127.0.0.1:9/t/v1' } } });
  assert.equal(config.snapshot, false);
  assert.equal(JSON.parse(opencodeConfig(['/job'], NOTHING)).providers, undefined);
});

test('a builder keeps its session; its environment has no credential, no git transport, no gh login and no proxy to the loopback', () => {
  const run = { model: 'openrouter/a/b', sessionId: 'ses_1', dbFile: '/data/oc.db', dir: '/run', builder: true };
  assert.ok(!opencodeArgs(run).includes('--archived'));
  assert.ok(!opencodeArgs(run).includes('--auto'));
  assert.ok(opencodeArgs({ ...run, builder: false }).includes('--archived'));
  const env = builderEnv({ PATH: '/bin', GH_TOKEN: 'x', GITHUB_TOKEN: 'y', OPENROUTER_API_KEY: 'z', NO_PROXY: 'corp' }, run, '{}', 'tok');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up value of a test
  assert.equal(env.OPENROUTER_API_KEY, 'tok');
  assert.deepEqual([env.GH_TOKEN, env.GITHUB_TOKEN], [undefined, undefined]);
  assert.equal(env.GIT_ALLOW_PROTOCOL, 'none');
  assert.equal(env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(env.GH_CONFIG_DIR, '/run/gh');
  assert.equal(env.NO_PROXY, 'corp,127.0.0.1');
  assert.equal(env.no_proxy, 'corp,127.0.0.1');
  assert.equal(env.OPENCODE_DB, '/data/oc.db');
  assert.equal(builderEnv({ no_proxy: 'low' }, run, '{}', 't').NO_PROXY, 'low,127.0.0.1');
  assert.equal(builderEnv({}, run, '{}', 't').NO_PROXY, '127.0.0.1');
});
