// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice in the shared catalog: what can be saved, and what it is before anyone chooses.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const M = require(srcPaths.file('shared/src/settings-model'));
const { usualVoiceKeys } = require(srcPaths.file('src/common/voice-choices'));
const { refusal } = require(srcPaths.file('src/common/shortcuts/keys'));
const { SETTING_DEFAULTS } = require(srcPaths.file('src/main/app/setting-defaults'));

const fields = M.FIELDS.filter((field) => field.tab === 'voice');
const save = (patch) => M.validateGlobalPatch(patch, { harnessIds: [], shellProfileIds: [] });

test('the voice is off until the user turns it on, but for the button that dictates, and is set for the whole computer', () => {
  assert.deepEqual(Object.fromEntries(fields.map((field) => [field.key, field.default])), {
    voiceEngine: '',
    voiceLanguage: '',
    voiceDictationButton: true,
    voiceWriteWhileSpeaking: false,
    voiceShortcut: 'Ctrl+Alt+KeyV',
    voiceMicrophone: '',
    voiceAlwaysListening: false,
    voiceModel: 'qwen3.5:4b-q4_K_M',
    voiceMayWrite: false,
    voiceMayStart: false,
    voiceMayStop: false,
    voiceMayCarryOut: false,
    voiceMayUseScreen: false,
    voiceMayDoLasting: false,
    voiceMayWhenUnsure: false,
  });
  assert.ok(fields.every((field) => !field.folder && field.label && field.help));
});

test('the keys before anyone chooses write no character: on Windows, Ctrl+Alt is AltGr', () => {
  assert.deepEqual(['darwin', 'linux', 'win32'].map(usualVoiceKeys), ['Ctrl+Alt+KeyV', 'Ctrl+Alt+KeyV', 'Cmd+Alt+KeyV']);
  assert.equal(refusal(usualVoiceKeys('win32'), false), null);
  assert.equal(SETTING_DEFAULTS.voiceShortcut, usualVoiceKeys(process.platform));
});

test('it has a tab on the computer and on the phone, and what is about who sits at the computer is marked', () => {
  for (const tabs of [M.DESKTOP_TABS, M.PHONE_TABS]) assert.ok(tabs.some(({ key, label }) => key === 'voice' && label === 'Voice'));
  assert.deepEqual(
    M.FIELDS.filter(({ tab, where }) => tab === 'voice' && where === 'computer').map(({ key }) => key),
    ['voiceDictationButton', 'voiceWriteWhileSpeaking', 'voiceShortcut', 'voiceMicrophone', 'voiceAlwaysListening', 'voiceMayWrite', 'voiceMayStart', 'voiceMayStop', 'voiceMayCarryOut', 'voiceMayUseScreen', 'voiceMayDoLasting', 'voiceMayWhenUnsure'],
  );
});

test('a language is one of the list, and the rest is text of a sane length', () => {
  assert.deepEqual(save({ voiceLanguage: 'it', voiceShortcut: 'F6', voiceMicrophone: 'MacBook Pro Microphone', voiceEngine: 'parakeet-ultra', voiceAlwaysListening: true }).ok, true);
  assert.deepEqual(save({ voiceShortcut: '' }).ok, true, 'no shortcut');
  for (const patch of [{ voiceLanguage: 'xx' }, { voiceAlwaysListening: 'yes' }, { voiceShortcut: 'x'.repeat(65) }, { voiceMicrophone: 7 }, { voiceEngine: 'x'.repeat(65) }]) assert.equal(save(patch).ok, false, JSON.stringify(patch));
});
