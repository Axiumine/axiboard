// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice in the shared catalog: what can be saved, and what it is before anyone chooses.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const M = require(srcPaths.file('shared/src/settings-model'));

const fields = M.FIELDS.filter((field) => field.tab === 'voice');
const save = (patch) => M.validateGlobalPatch(patch, { harnessIds: [], shellProfileIds: [] });

test('the voice is off until the user turns it on, and is set for the whole computer', () => {
  assert.deepEqual(Object.fromEntries(fields.map((field) => [field.key, field.default])), {
    voiceEngine: '', voiceLanguage: '', voiceShortcut: 'Ctrl+Alt+KeyV', voiceMicrophone: '', voiceAlwaysListening: false, voiceModel: 'qwen3.5:4b',
  });
  assert.ok(fields.every((field) => !field.folder && field.label && field.help));
});

test('it has a tab on the computer, and none on the phone, whose microphone is another one', () => {
  assert.ok(M.DESKTOP_TABS.some(({ key, label }) => key === 'voice' && label === 'Voice'));
  assert.ok(!M.PHONE_TABS.some(({ key }) => key === 'voice'));
});

test('a language is one of the list, and the rest is text of a sane length', () => {
  assert.deepEqual(save({ voiceLanguage: 'it', voiceShortcut: 'F6', voiceMicrophone: 'MacBook Pro Microphone', voiceEngine: 'parakeet-ultra', voiceAlwaysListening: true }).ok, true);
  assert.deepEqual(save({ voiceShortcut: '' }).ok, true, 'no shortcut');
  for (const patch of [{ voiceLanguage: 'xx' }, { voiceAlwaysListening: 'yes' }, { voiceShortcut: 'x'.repeat(65) }, { voiceMicrophone: 7 }, { voiceEngine: 'x'.repeat(65) }]) assert.equal(save(patch).ok, false, JSON.stringify(patch));
});
