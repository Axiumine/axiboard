// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which CLI, model and effort a started session gets (start-choice.ts): what
// the caller names, then the user's choice in Settings › CLIs & sessions, then the
// folder's settings and the caller's own CLI. session-control.test.js has the
// same through start_session.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { withStartChoice } = require(srcPaths.file('src/main/start-choice'));

const FOLDER = { agentSessions: true, model: 'haiku', effort: 'low', codexModel: 'gpt-folder', codexEffort: 'medium' };
const choice = (provider, model = '', effort = '') => ({ ...FOLDER, workSessionsProvider: provider, workSessionsModel: model, workSessionsEffort: effort });
const allOn = () => true;
/** The CLI, and its model and effort as the folder's settings then have them. */
function chosen(args, own, settings, isOn = allOn) {
  const { cli, settings: with_, fallback } = withStartChoice(args, own, settings, isOn);
  const [model, effort] = { claude: ['model', 'effort'], codex: ['codexModel', 'codexEffort'], opencode: ['opencodeModel', 'opencodeEffort'] }[cli];
  return [cli, with_[model], with_[effort], ...(fallback ? ['can do without'] : [])];
}

test("without a choice of the user, the very settings of the folder and the caller's CLI", () => {
  for (const settings of [FOLDER, choice('')]) {
    for (const args of [{}, { cli: 'codex' }, { model: 'opus' }, { effort: 'max' }]) {
      const got = withStartChoice(args, 'claude', settings, allOn);
      assert.equal(got.settings, settings, 'nothing laid over them');
      assert.deepEqual([got.cli, got.fallback], [args.cli ?? 'claude', undefined]);
    }
  }
});

test("the user's choice when the caller names nothing, whatever the caller's CLI", () => {
  assert.deepEqual(chosen({}, 'claude', choice('codex', 'gpt-mine', 'high')), ['codex', 'gpt-mine', 'high']);
  assert.deepEqual(chosen({}, 'opencode', choice('claude', 'opus', 'max')), ['claude', 'opus', 'max']);
});

test('a model of the choice comes with its effort, also when that is the default one', () => {
  assert.deepEqual(chosen({}, 'claude', choice('codex', 'gpt-mine')), ['codex', 'gpt-mine', '']);
});

test("what the choice leaves out comes from the folder's settings for that CLI", () => {
  assert.deepEqual(chosen({}, 'claude', choice('codex')), ['codex', 'gpt-folder', 'medium']);
  assert.deepEqual(chosen({}, 'claude', choice('codex', '', 'high')), ['codex', 'gpt-folder', 'high']);
});

test('the CLI the caller names wins: the choice counts only when it is for that one', () => {
  assert.deepEqual(chosen({ cli: 'claude' }, 'claude', choice('codex', 'gpt-mine', 'high')), ['claude', 'haiku', 'low']);
  assert.deepEqual(chosen({ cli: 'codex' }, 'claude', choice('codex', 'gpt-mine', 'high')), ['codex', 'gpt-mine', 'high']);
});

test("a model named without a CLI is one of the caller's own", () => {
  assert.deepEqual(chosen({ model: 'opus' }, 'claude', choice('codex', 'gpt-mine', 'high')), ['claude', 'haiku', 'low'], 'and nothing of the choice with it');
  assert.deepEqual(chosen({ model: 'opus' }, 'claude', choice('claude', 'sonnet', 'max')), ['claude', 'haiku', 'low'], 'nor the effort chosen for another model');
  assert.deepEqual(chosen({ model: 'sonnet' }, 'claude', choice('claude', 'sonnet', 'max')), ['claude', 'sonnet', 'max']);
  assert.deepEqual(chosen({ model: 'opus' }, 'claude', choice('claude', '', 'max')), ['claude', 'haiku', 'max'], 'an effort chosen for any model stays');
});

test("an effort named alone goes on the user's CLI and model", () => {
  assert.deepEqual(chosen({ effort: 'ultra' }, 'claude', choice('codex', 'gpt-mine', 'high')).slice(0, 2), ['codex', 'gpt-mine']);
});

test("an effort named alone that the chosen CLI is not known to have stays with the caller's own CLI", () => {
  assert.deepEqual(chosen({ effort: 'ultra' }, 'codex', choice('claude', 'opus', 'max')), ['codex', 'gpt-folder', 'medium'], 'Claude Code has no such effort');
  assert.deepEqual(chosen({ effort: 'max' }, 'claude', choice('opencode', 'a/b', 'high')), ['claude', 'haiku', 'low'], 'with OpenCode it depends on the model');
  assert.deepEqual(chosen({ effort: 'max' }, 'opencode', choice('opencode', 'a/b', 'high')).slice(0, 2), ['opencode', 'a/b'], "the caller's own CLI is the chosen one");
});

test("a CLI that is turned off is not used, and the caller's starts as before", () => {
  const settings = choice('codex', 'gpt-mine', 'high');
  const got = withStartChoice({}, 'claude', settings, (cli) => cli !== 'codex');
  assert.deepEqual([got.cli, got.settings], ['claude', settings]);
});

test('a saved name that cannot be used is left out instead of stopping the start', () => {
  assert.deepEqual(chosen({}, 'claude', choice('claude', 'two words', 'max')), ['claude', 'haiku', 'max']);
  assert.deepEqual(chosen({}, 'claude', choice('claude', 'opus', 'gone')), ['claude', 'opus', '']);
  assert.deepEqual(chosen({}, 'claude', choice('opencode', 'sonnet', 'high')), ['opencode', undefined, undefined]);
  assert.deepEqual(chosen({}, 'claude', { ...FOLDER, workSessionsProvider: 'local', workSessionsModel: 'x' }), ['claude', 'haiku', 'low']);
});

test('OpenCode checks the names before it starts: there is a way to start without those of the choice', () => {
  const settings = choice('opencode', 'a/b', 'high');
  assert.deepEqual(chosen({}, 'claude', settings), ['opencode', 'a/b', 'high', 'can do without']);
  assert.equal(withStartChoice({}, 'claude', settings, allOn).fallback, settings);
  assert.equal(withStartChoice({ cli: 'opencode', model: 'c/d' }, 'claude', settings, allOn).fallback, undefined, 'a model the caller names is not given up');
});
