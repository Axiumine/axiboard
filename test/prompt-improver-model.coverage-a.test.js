// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver's settings and small helpers, from the TypeScript source loaded as it is
// (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const M = require('../shared/src/prompt-improver-model.ts');

test('the constants the window, the phone and main read', () => {
  assert.deepEqual([...M.ENGINES], ['session', 'claude', 'codex', 'opencode']);
  assert.deepEqual([...M.CLIS], ['claude', 'codex', 'opencode']);
  assert.deepEqual([...M.MODES], ['recent', 'none']);
  assert.equal(M.MAX_PROMPT, 32768);
  assert.equal(M.MAX_TEMPLATE, 32768);
  assert.match(M.SYSTEM_PROMPT, /never run tools/);
  assert.deepEqual(
    M.PLACEHOLDERS.map((p) => p.name),
    ['{{prompt}}', '{{cli}}', '{{project}}'],
  );
  for (const placeholder of M.PLACEHOLDERS.slice(1)) assert.ok(M.DEFAULT_TEMPLATE.includes(placeholder.name));
  assert.ok(M.DEFAULT_TEMPLATE.endsWith('{{prompt}}'));
  assert.deepEqual(M.DEFAULT_SETTINGS, {
    enabled: true,
    confirm: true,
    engine: 'session',
    context: 'recent',
    recentTurns: 6,
    models: { claude: '', codex: '', opencode: '' },
    timeoutSec: 120,
    template: null,
  });
});

test('normalizeSettings gives the defaults, as a copy, for anything that is not an object', () => {
  for (const raw of [undefined, null, 'text', 5, [], [1]]) {
    const out = M.normalizeSettings(raw);
    assert.deepEqual(out, M.DEFAULT_SETTINGS);
    assert.notEqual(out.models, M.DEFAULT_SETTINGS.models);
  }
});

test('normalizeSettings keeps the right values and drops the wrong ones one by one', () => {
  const kept = M.normalizeSettings({ enabled: false, confirm: false, engine: 'opencode', context: 'none', recentTurns: 3, timeoutSec: 90 });
  assert.deepEqual(kept, { ...M.DEFAULT_SETTINGS, enabled: false, confirm: false, engine: 'opencode', context: 'none', recentTurns: 3, timeoutSec: 90 });
  const wrong = M.normalizeSettings({ enabled: 'no', confirm: 1, engine: 'gpt', context: 'fork', recentTurns: '3', timeoutSec: 2.5, models: 'x', template: 7 });
  assert.deepEqual(wrong, M.DEFAULT_SETTINGS);
});

test('normalizeSettings clamps the number of turns and the time limit', () => {
  assert.equal(M.normalizeSettings({ recentTurns: -4 }).recentTurns, 0);
  assert.equal(M.normalizeSettings({ recentTurns: 99 }).recentTurns, 20);
  assert.equal(M.normalizeSettings({ recentTurns: 0 }).recentTurns, 0);
  assert.equal(M.normalizeSettings({ timeoutSec: 5 }).timeoutSec, 20);
  assert.equal(M.normalizeSettings({ timeoutSec: 99999 }).timeoutSec, 600);
});

test('normalizeSettings trims a model name and drops one that is not a plain name', () => {
  const out = M.normalizeSettings({ models: { claude: ' sonnet ', codex: 'a b', opencode: 'x'.repeat(121), extra: 'y' } });
  assert.deepEqual(out.models, { claude: 'sonnet', codex: '', opencode: '' });
  assert.deepEqual(M.normalizeSettings({ models: { claude: 5, codex: '', opencode: 'vendor/model:1' } }).models, { claude: '', codex: '', opencode: 'vendor/model:1' });
  assert.equal(M.normalizeSettings({ models: [] }).models.claude, '');
});

test("normalizeSettings keeps the user's template, and stores the default or a blank one as null", () => {
  assert.equal(M.normalizeSettings({ template: 'Mine {{prompt}}' }).template, 'Mine {{prompt}}');
  assert.equal(M.normalizeSettings({ template: M.DEFAULT_TEMPLATE }).template, null);
  assert.equal(M.normalizeSettings({ template: '  \n ' }).template, null);
  assert.equal(M.normalizeSettings({ template: '' }).template, null);
  assert.equal(M.normalizeSettings({ template: 'x'.repeat(M.MAX_TEMPLATE) }).template, 'x'.repeat(M.MAX_TEMPLATE));
  assert.equal(M.normalizeSettings({ template: 'x'.repeat(M.MAX_TEMPLATE + 1) }).template, null);
});

test('validateSettings refuses what is not an object, and a setting it does not know', () => {
  for (const raw of [null, undefined, 'x', 4, []]) assert.deepEqual(M.validateSettings(raw), { ok: false, error: 'Settings must be an object.' });
  assert.deepEqual(M.validateSettings({ colour: 'red' }), { ok: false, error: 'Unknown setting: colour.' });
});

test('validateSettings names the first wrong value', () => {
  const error = (raw) => M.validateSettings(raw).error;
  assert.equal(error({ enabled: 1 }), 'enabled must be true or false.');
  assert.equal(error({ confirm: 'yes' }), 'confirm must be true or false.');
  assert.equal(error({ engine: 'gpt' }), 'engine must be one of session, claude, codex, opencode.');
  assert.equal(error({ context: 'fork' }), 'context must be one of recent, none.');
  for (const recentTurns of [-1, 21, 2.5, '3', null]) assert.equal(error({ recentTurns }), 'recentTurns must be a whole number from 0 to 20.');
  for (const timeoutSec of [19, 601, 30.5, '60']) assert.equal(error({ timeoutSec }), 'timeoutSec must be a whole number from 20 to 600.');
});

test('validateSettings checks the models and the template', () => {
  const error = (raw) => M.validateSettings(raw).error;
  for (const models of [null, 'x', []]) assert.equal(error({ models }), 'models must be an object.');
  assert.equal(error({ models: { gemini: 'x' } }), 'Unknown CLI in models: gemini.');
  assert.equal(error({ models: { claude: 5 } }), 'The model for claude is not a plain model name.');
  assert.equal(error({ models: { codex: 'a b' } }), 'The model for codex is not a plain model name.');
  assert.equal(error({ template: 5 }), 'template must be text or null.');
  assert.equal(error({ template: 'x'.repeat(M.MAX_TEMPLATE + 1) }), `The improver prompt is longer than ${M.MAX_TEMPLATE} characters.`);
});

test('validateSettings gives the normalized settings back, whole, when everything is right', () => {
  assert.deepEqual(M.validateSettings({}), { ok: true, value: M.DEFAULT_SETTINGS });
  const edge = M.validateSettings({ recentTurns: 0, timeoutSec: 20, template: null, models: {} });
  assert.deepEqual(edge, { ok: true, value: { ...M.DEFAULT_SETTINGS, recentTurns: 0, timeoutSec: 20 } });
  const full = M.validateSettings({
    enabled: false,
    confirm: false,
    engine: 'claude',
    context: 'none',
    recentTurns: 20,
    timeoutSec: 600,
    models: { opencode: ' opencode/big-pickle ' },
    template: 'Mine {{prompt}}',
  });
  assert.deepEqual(full.value, {
    enabled: false,
    confirm: false,
    engine: 'claude',
    context: 'none',
    recentTurns: 20,
    timeoutSec: 600,
    models: { claude: '', codex: '', opencode: 'opencode/big-pickle' },
    template: 'Mine {{prompt}}',
  });
});

test("templateOf is the user's template, or the default for a missing, blank or odd one", () => {
  assert.equal(M.templateOf({ template: 'Mine' }), 'Mine');
  for (const settings of [null, undefined, {}, { template: null }, { template: '  ' }, { template: 5 }]) assert.equal(M.templateOf(settings), M.DEFAULT_TEMPLATE);
});

test("engineFor takes the chosen CLI, else the session's, else Claude", () => {
  assert.equal(M.engineFor({ engine: 'opencode' }, 'claude'), 'opencode');
  assert.equal(M.engineFor({ engine: 'session' }, 'codex'), 'codex');
  assert.equal(M.engineFor({ engine: 'session' }, 'unknown'), 'claude');
  assert.equal(M.engineFor({ engine: 'gpt' }, 'opencode'), 'opencode', 'an engine that is not a CLI is no choice');
  assert.equal(M.engineFor({}, 'codex'), 'codex');
  assert.equal(M.engineFor(null, 'codex'), 'codex');
  assert.equal(M.engineFor(undefined, undefined), 'claude');
});

test('cliLabel is the CLI\'s name for people, the word itself when unknown, "CLI" when none', () => {
  assert.equal(M.cliLabel('claude'), 'Claude Code');
  assert.equal(M.cliLabel('codex'), 'Codex');
  assert.equal(M.cliLabel('opencode'), 'OpenCode');
  assert.equal(M.cliLabel('aider'), 'aider');
  for (const none of [null, undefined, '']) assert.equal(M.cliLabel(none), 'CLI');
});

test('cleanMultiline unifies line ends and drops control characters, but keeps tabs and new lines', () => {
  assert.equal(M.cleanMultiline('a\r\nb\rc\nd'), 'a\nb\nc\nd');
  assert.equal(M.cleanMultiline('a\u0000b\u0007c\u001bd\u007fe\u009ff'), 'abcdef');
  assert.equal(M.cleanMultiline('tab\there\nline'), 'tab\there\nline');
  assert.equal(M.cleanMultiline(null), '');
  assert.equal(M.cleanMultiline(undefined), '');
  assert.equal(M.cleanMultiline(42), '42');
});

test('checkPrompt wants some text, not more than the limit', () => {
  assert.deepEqual(M.checkPrompt('fix it'), { ok: true });
  assert.deepEqual(M.checkPrompt('x'.repeat(M.MAX_PROMPT)), { ok: true });
  for (const prompt of ['', '   ', null, undefined, 3, {}]) assert.deepEqual(M.checkPrompt(prompt), { ok: false, error: 'There is no prompt to improve.' });
  assert.deepEqual(M.checkPrompt('x'.repeat(M.MAX_PROMPT + 1)), { ok: false, error: 'The prompt is longer than 32768 characters.' });
});

test('fillTemplate fills the placeholders, with or without spaces inside the braces', () => {
  assert.equal(M.fillTemplate('To {{cli}} in {{ project }}: {{prompt}}!', { prompt: 'P', cli: 'Codex', project: 'demo' }), 'To Codex in demo: P!');
  assert.equal(M.fillTemplate('{{prompt}} and {{ prompt }}', { prompt: 'P' }), 'P and P');
  assert.equal(M.fillTemplate('{{cli}}/{{project}}/{{prompt}}', { prompt: 'costs $& and $1' }), '//costs $& and $1', 'no replacement patterns, and values default to nothing');
});

test('fillTemplate puts the prompt at the end when the template has no place for it', () => {
  assert.equal(M.fillTemplate('Improve it.\n', { prompt: 'P' }), 'Improve it.\n\nP');
  assert.equal(M.fillTemplate('For {{cli}}', { prompt: 'P', cli: 'Codex' }), 'For Codex\n\nP');
  assert.equal(M.fillTemplate('Improve it.', null), 'Improve it.\n\n');
  assert.equal(M.fillTemplate(undefined, undefined), '\n\n');
  assert.equal(M.fillTemplate(null, { prompt: 'P' }), '\n\nP');
});
