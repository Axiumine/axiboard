// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tab of Settings as rows: which settings it has and how their values read.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KEPT_ON, fieldsFor } from '@axiboard/shared/settings-fields';
import { DESKTOP_TABS } from '@axiboard/shared/settings-model';
import { catalogRows, kindOf, valueText } from '../../../src/views/settings/rows';
import { SETTINGS_TABS, isLeftOut, sectionsOf } from '../../../src/views/settings/sections';
import { installationRows } from '../../../src/views/settings/links';
import { infoWith } from './fixtures';

const fields = (['application', 'notifications', 'agents', 'features', 'editor', 'voice'] as const).flatMap((tab) => fieldsFor(tab).flatMap((section) => section.fields));
const field = (key: string) => fields.find((one) => one.key === key) ?? assert.fail(key);
const row = (tab: 'application' | 'agents', id: string, info = infoWith()) => catalogRows(tab, info).find((one) => one.id === id) ?? assert.fail(id);

test('the tabs are the desktop’s pages, in the order of its index and with its words', () => {
  assert.deepEqual(
    SETTINGS_TABS.map(({ label }) => label),
    ['Application', 'Notifications', 'Editor', 'Shortcuts', 'Claude Code', 'CLIs', 'Agents & Squads', 'Prompt Improver', 'Voice', 'Features', 'Node Knowledge', 'Installers'],
  );
  const labels = new Map<string, string>(SETTINGS_TABS.map(({ key, label }) => [key, label]));
  for (const { key, label } of DESKTOP_TABS) assert.equal(labels.get(key), label, key);
});

test('what a server does not have, and what another area shows, is left out', () => {
  for (const key of ['agentsSeeScreen', 'axiboardUsesScreen', 'uiFont', 'codeFont', 'navBackDepth', 'editorPrefs.minimap', 'editorPrefs.stickyScroll', 'editorPrefs.whitespace']) assert.equal(isLeftOut(field(key)), true, key);
  for (const key of ['workSessionsModel', 'languageServers', 'accentColor', 'editorPrefs.vim', 'editorPrefs.usageHints']) assert.equal(isLeftOut(field(key)), false, key);
  assert.deepEqual(
    catalogRows('editor', infoWith()).map(({ title }) => title),
    ['Usages', 'Vim Mode', 'Language Servers'],
  );
  // Only the app's own look takes the accent.
  assert.ok(!catalogRows('application', infoWith({ appTheme: 'dracula' })).some(({ id }) => id === 'accentColor'));
  // The side bar and the cards of the terminal read these, so the terminal sets them.
  for (const key of ['visibleSessionCount', 'sessionMaxAgeDays', 'sidebarMessageCount', 'notificationsNumber']) assert.equal(isLeftOut(field(key)), false, key);
  // The terminal alerts as the desktop app does, so its switch for the alerts is there, said for a terminal.
  assert.match(catalogRows('notifications', infoWith()).find((one) => one.id === 'desktopNotifications')?.help ?? '', /your terminal/);
  const agents = sectionsOf('agents', infoWith()).flatMap((section) => section.fields.map((one) => one.key));
  assert.ok(agents.includes('workSessionsProvider') && agents.includes('workReasoningProvider'));
  assert.ok(!sectionsOf('features', infoWith()).some(({ section }) => section === 'Screen'));
  assert.ok(!sectionsOf('agents', infoWith({}, { harnesses: [] })).some(({ section }) => section === 'CLI Agents'));
});

test('a value is said in words', () => {
  const info = infoWith();
  assert.equal(valueText(field('chrome'), true, info), 'On');
  assert.equal(valueText(field('permissionMode'), null, info), "Claude Code's own setting");
  assert.equal(valueText(field('shellProfile'), 'fish', info), 'fish');
  assert.equal(valueText(field('accentColor'), '#8088ff', info), 'Indigo (default)');
  assert.equal(valueText(field('accentColor'), '#010203', info), 'Custom #010203');
  assert.equal(valueText(field('worktreeName'), '', info), 'Not set');
  assert.equal(valueText(field('codexModel'), undefined, info), 'Not set');
  assert.equal(valueText(field('agentSessionsForbid'), 'a\nb', info), '2 lines');
  assert.equal(valueText(field('visibleSessionCount'), 5, info), '5');
  assert.deepEqual(
    ['chrome', 'disabledHarnesses', 'permissionMode', 'accentColor', 'codexModel'].map((key) => kindOf(field(key))),
    ['switch', 'switch', 'choice', 'choice', 'text'],
  );
});

test('a row for each setting, one for each CLI, and the last CLI on stays on', () => {
  assert.equal(row('agents', 'harness:codex').value, 'On');
  assert.equal(row('agents', 'harness:codex').locked, false);
  const one = row('agents', 'harness:claude', infoWith({ disabledHarnesses: ['codex'] }));
  assert.deepEqual([one.locked, one.help, one.title, one.harness], [true, KEPT_ON, 'Claude Code', 'claude']);
  assert.match(row('application', 'terminalEngine').help, /Now: inside Axiboard/);
});

test('Project Templates come after Projects Folder, only to be seen', () => {
  const ids = catalogRows('application', infoWith()).map(({ id }) => id);
  assert.equal(ids[ids.indexOf('projectsRoot') + 1], 'templates');
  assert.equal(row('application', 'templates').value, 'No templates folder on the computer.');
  assert.equal(row('application', 'templates', infoWith({}, { templatesDir: '/data/templates' })).value, '/data/templates');
});

test('Installation opens the check of the installation, not the list of installers', () => {
  assert.equal(installationRows()[0]?.opens, 'installers.check');
});

test('Voice sets what the voice may do, and nothing of a microphone or of a screen', () => {
  for (const key of ['voiceEngine', 'voiceModel', 'voiceDictationButton', 'voiceWriteWhileSpeaking', 'voiceShortcut', 'voiceMicrophone', 'voiceAlwaysListening']) assert.equal(isLeftOut(field(key)), true, key);
  for (const key of ['voiceLanguage', 'voiceMayWrite', 'voiceMayStart', 'voiceMayStop', 'voiceMayCarryOut', 'voiceMayDoLasting', 'voiceMayWhenUnsure']) assert.equal(isLeftOut(field(key)), false, key);
  // A server gives no value of the switch for the mouse and the keyboard, so it has no row of it.
  const info = infoWith();
  Reflect.deleteProperty(info.values, 'voiceMayUseScreen');
  assert.deepEqual(
    catalogRows('voice', info).map(({ id }) => id),
    ['voiceLanguage', 'voiceMayWrite', 'voiceMayStart', 'voiceMayStop', 'voiceMayCarryOut', 'voiceMayDoLasting', 'voiceMayWhenUnsure'],
  );
});
