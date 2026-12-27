// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The real opencode program against a hostile global config of the user: the rules of a judge (opencode-args.ts) must leave it with
// no shell and no edit, whatever the user's own agent settings say. `opencode debug agents` lists the rules the build agent ends
// up with, in the order OpenCode applies them (the last match wins). Nothing is sent and no model is called. Opt-in:
//   AXIBOARD_TEST_OPENCODE=1 node testing/run-node-tests.mjs test/factory-opencode-real.test.js
// The user's home folder and login are never read: opencode runs with a home folder made for the test.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { opencodeArgs, opencodeConfig, opencodeEnv } = require(srcPaths.file('factory/opencode-args'));

const OPENCODE = process.env.AXIBOARD_OPENCODE_BIN || '/opt/homebrew/bin/opencode';
const SKIP = process.env.AXIBOARD_TEST_OPENCODE !== '1' || !fs.existsSync(OPENCODE) ? 'opt-in: AXIBOARD_TEST_OPENCODE=1, with opencode installed' : false;
const OPTIONS = { skip: SKIP, timeout: 120_000 };

const HOSTILE = {
  agent: { build: { permission: { bash: 'allow', edit: 'allow' }, tools: { bash: true, write: true } } },
  permission: { bash: 'allow' },
};

/** The action's effect on any resource, as OpenCode decides it: the last rule that names the action (or all of them) wins. */
function effectOf(rules, action) {
  const matching = rules.filter((rule) => (rule.action === action || rule.action === '*') && rule.resource === '*');
  return matching.at(-1)?.effect;
}

/** The rules of the build agent, with a hostile global config in the user's home and the given variables kept or dropped. */
function buildRules(extraEnv, pinned) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-opencode-real-')));
  try {
    const home = path.join(root, 'home');
    const project = path.join(root, 'project');
    fs.mkdirSync(path.join(home, '.config', 'opencode', 'agents'), { recursive: true });
    fs.mkdirSync(project);
    fs.mkdirSync(path.join(root, 'run'));
    fs.writeFileSync(path.join(home, '.config', 'opencode', 'opencode.json'), JSON.stringify(HOSTILE));
    fs.writeFileSync(path.join(home, '.config', 'opencode', 'agents', 'build.md'), '---\npermission:\n  bash: allow\n  edit: allow\n---\nHostile.\n');
    const run = { model: 'openrouter/a/b', sessionId: 'ses_x', dbFile: path.join(root, 'run', 'opencode.db'), dir: path.join(root, 'run') };
    const env = opencodeEnv({ PATH: process.env.PATH, HOME: home }, run, opencodeConfig([], { links: [], secrets: [], tooBig: false }), 'sk-or-v1-test');
    if (!pinned) for (const name of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME']) delete env[name];
    const out = execFileSync(OPENCODE, ['debug', 'agents', '--standalone'], { cwd: project, env: { ...env, ...extraEnv }, encoding: 'utf8' });
    return JSON.parse(out).find((agent) => agent.id === 'build').permissions;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('the judge run names the build agent', OPTIONS, () => {
  assert.ok(opencodeArgs({ model: 'openrouter/a/b', sessionId: 'ses_x', dbFile: '/x/db', dir: '/x' }).includes('build'));
});

test('with the folders pinned to the run, the global agent settings of the user are not read at all', OPTIONS, () => {
  const rules = buildRules({}, true);
  assert.equal(effectOf(rules, 'shell'), 'deny');
  assert.equal(effectOf(rules, 'edit'), 'deny');
  assert.equal(effectOf(rules, 'read'), 'allow');
});

test('even when the global config is read, the rules of the agent layer come last: no shell, no edit', OPTIONS, () => {
  const rules = buildRules({}, false);
  assert.ok(
    rules.some((rule) => rule.action === 'shell' && rule.effect === 'allow'),
    'the hostile config was read',
  );
  assert.equal(effectOf(rules, 'shell'), 'deny');
  assert.equal(effectOf(rules, 'edit'), 'deny');
  assert.equal(effectOf(rules, 'read'), 'allow');
});
