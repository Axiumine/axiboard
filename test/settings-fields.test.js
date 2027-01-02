// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings as the phone and the terminal show them (settings-fields.ts), what can be picked for who does the
// work (settings-work-names.ts) and the words of an update (update-text.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const F = require(srcPaths.file('shared/src/settings-fields'));
const W = require(srcPaths.file('shared/src/settings-work-names'));
const U = require(srcPaths.file('shared/src/update-text'));
const { cliChoices } = require(srcPaths.file('shared/src/cli-choices'));
const { effectiveGlobalValues } = require(srcPaths.file('shared/src/settings-model'));

const harnesses = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
];
const infoWith = (values = {}) => ({
  values: { ...effectiveGlobalValues({}, {}), ...values },
  options: { harnesses, shellProfiles: [{ id: 'zsh', name: 'zsh' }], terminalEngine: { engine: 'hc' }, templatesDir: null },
});
const info = infoWith();
const all = ['application', 'notifications', 'features', 'agents', 'voice', 'editor'].flatMap((tab) => F.fieldsFor(tab).flatMap((s) => s.fields));
const field = (key) => all.find((f) => f.key === key);

test('the tabs have the fields of the catalog, the Editor one switch for each preference', () => {
  assert.equal(F.fieldsFor('application')[0].section, 'Application');
  assert.deepEqual(
    F.fieldsFor('editor')[0].fields.map((f) => f.key),
    ['editorPrefs.minimap', 'editorPrefs.stickyScroll', 'editorPrefs.whitespace', 'editorPrefs.usageHints', 'editorPrefs.vim', 'languageServers'],
  );
  assert.equal(F.savedValue(field('editorPrefs.vim'), info), false);
  assert.equal(F.computerHas(field('editorPrefs.vim'), info), true);
  assert.equal(F.computerHas(field('chrome'), { values: {} }), false);
  assert.equal(F.TEMPLATES_AFTER, 'projectsRoot');
  assert.ok(F.TEMPLATES.help);
  assert.match(F.harnessHelp('codex'), /codex sessions/);
});

test('a setting that is only shown says its value', () => {
  // By an older computer, which refuses it from a device.
  assert.equal(F.isReadOnly(field('agentsSeeScreen'), info), true);
  assert.equal(F.isReadOnly(field('agentsSeeScreen'), { ...info, options: { ...info.options, allFromDevices: true } }), false);
  assert.equal(F.isReadOnly(field('chrome'), info), false);
  const text = (key, values) => F.readOnlyText(field(key), infoWith(values));
  assert.equal(text('chrome', { chrome: true }), 'On');
  assert.equal(text('chrome', {}), 'Off');
  assert.equal(text('voiceMicrophone', { voiceMicrophone: '' }), 'The system’s');
  assert.equal(text('worktreeName', {}), 'Not set');
  assert.equal(text('voiceShortcut', { voiceShortcut: 'Ctrl+KeyV' }), 'Ctrl+V');
  assert.equal(text('codexModel', { codexModel: 'KeyV' }), 'KeyV');
  assert.equal(F.fieldText(field('permissionMode'), infoWith({ permissionMode: null })), '');
});

test('the choices are those of the catalog, with the shells of the computer, and no value has words of its own', () => {
  assert.deepEqual(F.choicesFor(field('shellProfile'), info).at(-1), { key: 'zsh', label: 'zsh', value: 'zsh' });
  assert.deepEqual(F.choicesFor(field('permissionMode'), info)[0], { key: '', label: "Claude Code's own setting", value: null });
  assert.deepEqual(F.choicesFor(field('chrome'), info), []);
  assert.deepEqual([F.choiceKey(undefined), F.choiceKey(null), F.choiceKey(3)], ['', '', '3']);
});

test('an edited control becomes the patch to save, nothing when it is the value in force, or why it is refused', () => {
  const parse = (key, raw, values) => F.parseFieldInput(field(key), raw, infoWith(values));
  assert.deepEqual(parse('visibleSessionCount', ' 9 '), { ok: true, patch: { visibleSessionCount: 9 } });
  assert.equal(parse('visibleSessionCount', 'x').ok, false);
  assert.equal(parse('visibleSessionCount', true).ok, false);
  assert.deepEqual(parse('shellProfile', 'zsh'), { ok: true, patch: { shellProfile: 'zsh' } });
  assert.equal(parse('shellProfile', 'fish').ok, false);
  assert.deepEqual(parse('accentColor', '#8088FF'), { ok: true, patch: null });
  assert.deepEqual(parse('accentColor', '#8088ff', { accentColor: '#5b9dff' }), { ok: true, patch: { accentColor: null } });
  assert.equal(parse('accentColor', false).ok, false);
  assert.deepEqual(parse('disabledHarnesses', ['codex']), { ok: true, patch: { disabledHarnesses: ['codex'] } });
  assert.equal(parse('disabledHarnesses', 'codex').ok, false);
  assert.deepEqual(parse('chrome', false), { ok: true, patch: null });
});

test('the CLIs switched off, and the last one on', () => {
  assert.deepEqual(F.harnessesOff(harnesses, [], 'codex', false), ['codex']);
  assert.deepEqual(F.harnessesOff(harnesses, ['codex'], 'codex', true), []);
  assert.equal(F.lastHarnessOn(harnesses, ['codex']), 'claude');
  assert.equal(F.lastHarnessOn(harnesses, []), null);
  assert.equal(F.lastHarnessOn(harnesses, ['claude', 'codex']), null);
});

test('the engine that runs the sessions now', () => {
  assert.equal(F.terminalEngineNow({ engine: 'hc', version: '1', source: 'bundled', session: 's' }), 'Now: herdr-core 1 (the copy inside the app), session "s".');
  assert.equal(F.terminalEngineNow({ engine: 'hc', version: '1', source: 'installed', path: '/opt/hc', session: 's' }), 'Now: herdr-core 1 (/opt/hc), session "s".');
  assert.equal(F.terminalEngineNow({ engine: 'inside', reason: 'No program.' }), 'Now: inside Axiboard. No program.');
  assert.equal(F.terminalEngineNow(null), 'Now: inside Axiboard.');
});

test('a control is saved once, and says how it went', async () => {
  const chrome = field('chrome');
  const commit = (raw, save, now = info) => F.commitField(chrome, raw, now, save);
  assert.equal((await F.commitField(chrome, true, undefined, async () => {})).saved, false);
  assert.match((await commit('yes', async () => {})).error, /on or off/);
  assert.deepEqual(await commit(false, async () => {}), { saved: false, error: null });
  assert.deepEqual(await commit(true, async () => ({ ok: true, settings: { chrome: true } })), { saved: true, error: null, stored: { chrome: true } });
  assert.deepEqual(await commit(true, async () => {}), { saved: true, error: null });
  const failing = (thrown) => commit(true, () => Promise.reject(thrown));
  assert.equal((await failing(new Error('No.'))).error, 'No.');
  assert.equal((await failing('No.')).error, 'Not saved');
});

test('the note after a save', () => {
  const clis = field('disabledHarnesses');
  assert.deepEqual(F.noteAfterSave(clis, [], { saved: false, error: 'No.' }), { error: 'No.' });
  assert.equal(F.noteAfterSave(clis, [], { saved: false, error: null }), null);
  assert.deepEqual(F.noteAfterSave(clis, ['claude', 'codex'], { saved: true, error: null, stored: { disabledHarnesses: ['codex'] } }), { error: F.KEPT_ON });
  assert.deepEqual(F.noteAfterSave(clis, ['codex'], { saved: true, error: null }), { saved: true });
});

test('a text shows the value read back, unless it is being typed in', () => {
  const name = field('worktreeName');
  assert.equal(F.textAfterSave(name, info, 'a', true), null);
  assert.equal(F.textAfterSave(name, infoWith({ worktreeName: 'b' }), 'a', false), 'b');
  assert.equal(F.textAfterSave(name, undefined, 'a', false), 'a');
});

test('a folder has the CLIs fields it may override, each following the global one until it has its own', () => {
  const keys = F.folderFields().flatMap((s) => s.fields.map((f) => f.key));
  assert.ok(keys.includes('permissionMode') && !keys.includes('disabledHarnesses'));
  assert.deepEqual(F.folderField(field('chrome'), undefined, info), { inherits: true, value: false, override: false });
  assert.deepEqual(F.folderField(field('chrome'), true, info), { inherits: false, value: true, override: false });
  const mode = F.folderField(field('permissionMode'), null, infoWith({ permissionMode: null }));
  assert.equal(mode.override, F.choicesFor(field('permissionMode'), info)[1].value);
  assert.equal(mode.override, 'auto', 'the first mode of the list, which an older computer takes too');
  assert.equal(F.folderField(field('codexModel'), null, { values: {} }).override, '');
  assert.equal(F.folderField(field('accentColor'), null, { values: {} }).override, null);
});

const clis = cliChoices(
  ['claude', 'codex', 'opencode'].map((id) => ({ id, enabled: true })),
  [
    { slug: 'gpt-a', efforts: ['low', 'high'], visible: true },
    { slug: 'gpt-b', efforts: ['low'], visible: true },
  ],
);

test('what can be picked for the model and the effort of who does the work', () => {
  const names = (key, values) => W.workNames(field(key), infoWith(values), clis).map((one) => one.key);
  assert.deepEqual(names('workSessionsModel', { workSessionsProvider: 'codex' }), ['', 'gpt-a', 'gpt-b']);
  assert.deepEqual(names('workSessionsEffort', { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a' }), ['', 'low', 'high']);
  assert.ok(names('workReasoningEffort', { workReasoningProvider: 'claude' }).length > 1);
  assert.deepEqual(names('workReasoningEffort', { workReasoningProvider: 'opencode' }), []);
  assert.deepEqual(names('workSessionsModel', { workSessionsProvider: '' }), []);
  assert.deepEqual(names('codexModel', {}), []);
  // An effort the lists have no words for says its own name.
  const odd = [{ cli: 'codex', on: true, models: [{ model: 'm', efforts: ['odd'] }] }];
  assert.equal(W.workNames(field('workSessionsEffort'), infoWith({ workSessionsProvider: 'codex', workSessionsModel: 'm' }), odd)[1].label, 'odd');
});

test('an effort the new model does not take is left behind', () => {
  const values = { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high' };
  const left = (key, model, changed) => W.effortLeftBehind(field(key), model, infoWith({ ...values, ...changed }), clis);
  assert.equal(left('workSessionsModel', 'gpt-b'), 'workSessionsEffort');
  assert.equal(left('workSessionsModel', ' gpt-a '), null);
  assert.equal(left('workSessionsModel', 'gpt-b', { workSessionsEffort: undefined }), null);
  assert.equal(left('workSessionsModel', 'a/b', { workSessionsProvider: 'opencode' }), null);
  assert.equal(left('workSessionsEffort', 'low'), null);
  assert.equal(left('codexModel', 'gpt-b'), null);
});

test('where an update is, what can be pressed and which page is worth a look', () => {
  const state = (phase, mode = 'auto') => ({ mode, phase, version: '2.0.0', problem: 'No.' });
  const line = (phase, mode) => U.updateLine('1.0.0', state(phase, mode));
  assert.equal(line('idle'), 'v1.0.0');
  assert.equal(line('checking'), 'v1.0.0 — checking…');
  assert.equal(line('current'), 'v1.0.0 — up to date');
  assert.equal(line('available'), 'v1.0.0 — v2.0.0 available');
  assert.equal(line('downloading'), 'v1.0.0 — downloading v2.0.0, 0%');
  assert.equal(line('ready'), 'v1.0.0 — v2.0.0 ready, restart to update');
  assert.equal(line('installing'), 'v1.0.0 — installing v2.0.0…');
  assert.equal(line('failed'), 'v1.0.0 — update failed. No.');
  assert.equal(U.updateLine(null, state('idle', 'off')), 'v? — this copy does not update itself');
  const actions = (phase, mode) => U.updateActions(state(phase, mode));
  assert.deepEqual([actions('ready', 'manual'), actions('idle', 'off'), actions('available'), actions('idle'), actions('current'), actions('failed'), actions('checking')], [['install'], [], ['download'], ['check'], ['check'], ['check'], []]);
  const pages = (phase, mode) => U.updatePages(state(phase, mode)).map((page) => page.label);
  assert.deepEqual([pages('available'), pages('ready', 'manual'), pages('failed'), pages('current')], [['Release notes'], ['Release notes', 'Download page'], ['Download page'], []]);
  assert.equal(U.releasePage(), `https://${U.SOURCE_ADDRESS}/releases/latest`);
  assert.equal(U.releasePage('2.0.0'), `https://${U.SOURCE_ADDRESS}/releases/tag/v2.0.0`);
  assert.deepEqual(Object.keys(U.UPDATE_LABELS), ['check', 'download', 'install']);
  assert.ok(U.MANUAL_HINT && U.RESTART.text);
});
