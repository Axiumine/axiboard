// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/session-config.ts, loaded from its source: what it refuses, and
// what it makes of an unknown CLI, of a null and of a missing object.
const test = require('node:test');
const assert = require('node:assert/strict');
const Config = require('../shared/src/session-config.ts');

test('an unknown CLI takes only the common fields, and a missing object holds no key', () => {
  assert.deepEqual(Config.fieldsFor('other'), Config.COMMON_FIELDS);
  assert.deepEqual(
    Config.COMMON_FIELDS.map((field) => field.key),
    ['preLaunchCmd', 'addDirs'],
  );
  assert.equal(Config.own(null, 'model'), false);
  assert.equal(Config.own(undefined, 'model'), false);
});

test('a toggle that is an optional field waits behind More options until it is on', (t) => {
  Config.FIELDS.claude.push({ key: 'futureToggle', label: 'Future toggle', type: 'boolean', default: false, more: true });
  t.after(() => {
    Config.FIELDS.claude.pop();
  });
  assert.ok(Config.fieldsBehindMore('claude', { futureToggle: false }).includes('futureToggle'));
  assert.ok(!Config.fieldsBehindMore('claude', { futureToggle: true }).includes('futureToggle'));
});

test('settings that are not an object, not text, or not one safe line are refused', () => {
  assert.throws(() => Config.normalizeOverrides('claude', ['model']), { message: 'Session settings must be an object' });
  assert.throws(() => Config.normalizeOverrides('claude', { model: 5 }), { message: 'Model must be text' });
  assert.throws(() => Config.normalizeOverrides('claude', { model: 'op\u0007us' }), { message: 'Model contains unsafe characters' });
  assert.throws(() => Config.normalizeOverrides('claude', { model: 'opus\nx' }), { message: 'Model must be a single line' });
  assert.deepEqual(Config.normalizeOverrides('claude', { appendSystemPrompt: 'one\ntwo ' }), { appendSystemPrompt: 'one\ntwo ' });
});

test('schedule settings are an object of CLI names', () => {
  assert.throws(() => Config.normalizeByCli('claude'), { message: 'Schedule settings must be an object' });
  assert.throws(() => Config.normalizeByCli({ Claude: {} }), { message: 'Invalid CLI' });
  assert.throws(() => Config.normalizeByCli({ constructor: {} }), { message: 'Invalid CLI' });
  assert.deepEqual(Config.normalizeByCli({ claude: { model: ' opus ' } }), { claude: { model: 'opus' } });
});

test('a null default is off for a toggle and blank for a text, and stays null for the permission mode', () => {
  const options = Config.resolveOptions('claude', { chrome: null, model: null, permissionMode: null });
  assert.equal(options.chrome, false);
  assert.equal(options.model, '');
  assert.equal(options.permissionMode, null);
});
