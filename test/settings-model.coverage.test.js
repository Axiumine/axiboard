// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs shared/src/settings-model.ts itself (test/settings-model.test.js runs its classic copy).
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require(srcPaths.file('shared/src/settings-model.ts'));
const AppThemes = require(srcPaths.file('shared/src/app-themes.ts'));

const ctx = { harnessIds: ['claude', 'codex'], shellProfileIds: ['zsh'] };
const globalError = (patch, c = ctx) => {
  const result = M.validateGlobalPatch(patch, c);
  assert.equal(result.ok, false, JSON.stringify(patch));
  return result.error;
};

test('the catalogs list tabs, themes, fonts, accents and Knowledge fields', () => {
  assert.deepEqual(
    M.DESKTOP_TABS.map((t) => t.key),
    ['application', 'notifications', 'features', 'agents', 'voice', 'editor', 'knowledge', 'improver'],
  );
  assert.deepEqual(
    M.PHONE_TABS.map((t) => t.key),
    ['computer', 'application', 'notifications', 'features', 'agents', 'voice', 'editor', 'knowledge', 'improver'],
  );
  assert.equal(M.APP_THEME_CHOICES[0].value, AppThemes.DEFAULT_THEME_ID);
  assert.deepEqual(
    M.UI_FONT_CHOICES.map((c) => c.value),
    ['default', 'inter', 'vscode'],
  );
  assert.equal(M.CODE_FONT_CHOICES.length, 6);
  assert.equal(M.ACCENT_DEFAULT, '#8088ff');
  assert.equal(M.ACCENT_PRESETS[0].color, M.ACCENT_DEFAULT);
  assert.equal(M.KNOWLEDGE_CONFIG_FIELDS.length, 10);
  assert.equal(M.KNOWLEDGE_SOURCE_LABELS.settings, 'chosen here');
  assert.deepEqual(
    M.EDITOR_PREFS.map((p) => p.name),
    ['minimap', 'stickyScroll', 'whitespace', 'usageHints', 'vim', 'languageServers'],
  );
  assert.equal(
    M.FIELDS.some((f) => f.key === 'editorPrefs'),
    true,
  );
});

test('validateGlobalPatch: bool, int, choice and the empty patch', () => {
  assert.equal(globalError(undefined), 'Nothing to save');
  assert.equal(globalError([]), 'Nothing to save');
  assert.equal(globalError({ nope: 1 }), 'Unsupported setting: nope');
  assert.equal(globalError({ chrome: 'yes' }), 'Chrome must be on or off');
  assert.deepEqual(M.validateGlobalPatch({ chrome: true }), { ok: true, patch: { chrome: true } }, 'the default context');
  assert.deepEqual(M.validateGlobalPatch({ chrome: true }, null), { ok: true, patch: { chrome: true } }, 'a null context');
  assert.equal(globalError({ ideBasePort: 5 }), 'IDE Port must be a whole number from 1024 to 65535');
  assert.deepEqual(M.validateGlobalPatch({ ideBasePort: 2000 }, ctx).patch, { ideBasePort: 2000 });
  assert.equal(globalError({ ideBasePort: 70000 }), 'IDE Port must be a whole number from 1024 to 65535');
  assert.equal(globalError({ appTheme: 'no-such-theme' }), 'Invalid Theme');
  assert.deepEqual(M.validateGlobalPatch({ appTheme: AppThemes.DEFAULT_THEME_ID }, ctx).patch, { appTheme: AppThemes.DEFAULT_THEME_ID });
  assert.equal(M.validateGlobalPatch({ shellProfile: 'zsh' }, ctx).ok, true);
  assert.equal(M.validateGlobalPatch({ shellProfile: 'auto' }, ctx).ok, true);
  assert.equal(M.validateGlobalPatch({ shellProfile: 'auto' }, {}).ok, true, 'no profile list');
  assert.equal(M.validateGlobalPatch({ shellProfile: 'zsh' }, {}).ok, false);
  assert.equal(M.validateGlobalPatch({ permissionMode: null }, ctx).ok, true, 'a choice may be null');
});

test('validateGlobalPatch: text and path checks', () => {
  assert.equal(globalError({ worktreeName: 5 }), 'Worktree Name must be text');
  assert.equal(globalError({ worktreeName: 'a\u0001b' }), 'Worktree Name contains unsafe characters');
  assert.equal(globalError({ worktreeName: 'a\nb' }), 'Worktree Name must be a single line');
  assert.equal(globalError({ worktreeName: 'x'.repeat(201) }), 'Worktree Name is too long (at most 200 characters)');
  assert.equal(globalError({ projectsRoot: 'relative' }), 'Projects Folder must be a full path, like ~/Code');
  assert.deepEqual(M.validateGlobalPatch({ projectsRoot: '' }, ctx).patch, { projectsRoot: '' });
  assert.deepEqual(M.validateGlobalPatch({ projectsRoot: ' ~/Code ' }, ctx).patch, { projectsRoot: '~/Code' });
});

test('validateGlobalPatch: the guard rules are expressions, one per line', () => {
  const ok = M.validateGlobalPatch({ agentSessionsForbid: '# a comment\n\nrm -rf\n!git status' }, ctx);
  assert.equal(ok.ok, true);
  assert.equal(globalError({ agentSessionsForbid: 'fine\n(broken' }), 'Commands to hold (one regular expression per line; empty for the built-in list): line 2 is not a regular expression');
  assert.match(globalError({ agentSessionsForbid: '\n\n!(x' }), /line 3 is not a regular expression/, 'the lines count as typed');
  assert.match(globalError({ agentSessionsForbid: '  [' }), /line 1 /);
});

test('validateGlobalPatch: color, harnesses and editor preferences', () => {
  assert.deepEqual(M.validateGlobalPatch({ accentColor: null }, ctx).patch, { accentColor: null });
  assert.deepEqual(M.validateGlobalPatch({ accentColor: ' #ABCDEF ' }, ctx).patch, { accentColor: '#abcdef' });
  assert.equal(globalError({ accentColor: 12 }), 'Accent Color must be a color like #8088ff');
  assert.deepEqual(M.validateGlobalPatch({ disabledHarnesses: ['codex', 'codex'] }, ctx).patch, { disabledHarnesses: ['codex'] });
  assert.equal(globalError({ disabledHarnesses: 'codex' }), 'Unknown CLI agent');
  assert.equal(globalError({ disabledHarnesses: [3] }), 'Unknown CLI agent');
  assert.equal(globalError({ disabledHarnesses: ['claude'] }, {}), 'Unknown CLI agent', 'no known agents');
  assert.equal(globalError({ editorPrefs: {} }), 'Editor preferences must name at least one preference');
  assert.equal(globalError({ editorPrefs: [true] }), 'Editor preferences must name at least one preference');
  assert.equal(globalError({ editorPrefs: { emacs: true } }), 'Unknown editor preference: emacs');
  assert.equal(globalError({ editorPrefs: { vim: 'on' } }), 'vim must be on or off');
  assert.deepEqual(M.validateGlobalPatch({ editorPrefs: { vim: true, minimap: false } }, ctx).patch, { editorPrefs: { vim: true, minimap: false } });
});

test('validateGlobalPatch reports a field kind it does not know', () => {
  const field = M.FIELDS.find((f) => f.key === 'chrome');
  const real = field.kind;
  field.kind = 'mystery';
  try {
    assert.equal(globalError({ chrome: true }), 'Unsupported setting: chrome');
  } finally {
    field.kind = real;
  }
});

test('validateFolderPatch only takes the fields a folder overrides, and null clears one', () => {
  assert.deepEqual(M.validateFolderPatch({ worktree: true }), { ok: true, patch: { worktree: true } });
  assert.deepEqual(M.validateFolderPatch({ worktree: null, codexModel: 'm' }), { ok: true, patch: { worktree: null, codexModel: 'm' } });
  assert.deepEqual(M.validateFolderPatch({ appTheme: 'x' }), { ok: false, error: 'Unsupported setting: appTheme' });
  assert.deepEqual(M.validateFolderPatch({ nope: 1 }), { ok: false, error: 'Unsupported setting: nope' });
  assert.equal(M.validateFolderPatch({ worktree: 'x' }).ok, false);
});

test('effectiveGlobalValues is the saved value, else the app default, else the catalog one', () => {
  const none = M.effectiveGlobalValues(null, undefined);
  assert.equal(none.visibleSessionCount, 5);
  assert.deepEqual(none.disabledHarnesses, []);
  assert.equal(none.terminalEngine, 'hc');
  assert.equal(none.accentColor, M.ACCENT_DEFAULT);
  assert.equal(none.appTheme, AppThemes.DEFAULT_THEME_ID);
  assert.deepEqual(none.editorPrefs, { minimap: true, stickyScroll: true, whitespace: false, usageHints: true, vim: false });

  const stored = { visibleSessionCount: 9, disabledHarnesses: ['codex'], terminalEngine: 'inside', accentColor: '#ABCDEF', uiFont: 'nope', codeFont: 'firaCode', appTheme: 'no-such-theme', editorPrefs: { vim: true, minimap: 'x' } };
  const merged = M.effectiveGlobalValues(stored, { visibleSessionCount: 7, sessionMaxAgeDays: 8, editorPrefs: { minimap: false, whitespace: true } });
  assert.equal(merged.visibleSessionCount, 9);
  assert.equal(merged.sessionMaxAgeDays, 8);
  assert.deepEqual(merged.disabledHarnesses, ['codex']);
  assert.notEqual(merged.disabledHarnesses, stored.disabledHarnesses, 'a copy of the list');
  assert.equal(merged.terminalEngine, 'inside');
  assert.equal(merged.accentColor, '#abcdef');
  assert.equal(merged.uiFont, 'default');
  assert.equal(merged.codeFont, 'firaCode');
  assert.equal(merged.appTheme, AppThemes.DEFAULT_THEME_ID);
  assert.deepEqual(merged.editorPrefs, { minimap: false, stickyScroll: true, whitespace: true, usageHints: true, vim: true }, 'saved first, then the app default');
  assert.equal(M.effectiveGlobalValues('x', [1]).visibleSessionCount, 5, 'non-objects are ignored');
});

test('isFieldShown hides a theme-only setting under another theme', () => {
  const accent = M.FIELDS.find((f) => f.key === 'accentColor');
  const chrome = M.FIELDS.find((f) => f.key === 'chrome');
  assert.equal(M.isFieldShown(chrome, null), true);
  assert.equal(M.isFieldShown(accent, null), true, 'no theme: the app theme');
  assert.equal(M.isFieldShown(accent, { appTheme: AppThemes.DEFAULT_THEME_ID }), true);
  assert.equal(M.isFieldShown(accent, { appTheme: 'no-such-theme' }), true, 'an unknown theme is the app theme');
  const other = M.APP_THEME_CHOICES.find((c) => c.value !== AppThemes.DEFAULT_THEME_ID).value;
  assert.equal(M.isFieldShown(accent, { appTheme: other }), false);
});

test('migrateTheme turns a saved Terminal Theme into the app theme', () => {
  assert.deepEqual(M.migrateTheme({ terminalTheme: 'tokyoNight', x: 1 }), { terminalTheme: 'tokyoNight', x: 1, appTheme: 'tokyo-night' });
  assert.equal(M.migrateTheme({ terminalTheme: 'dracula' }).appTheme, 'dracula');
  assert.equal(M.migrateTheme({ terminalTheme: 'tokyoNight', appTheme: 'axiboard' }), null, 'a theme saved already');
  assert.equal(M.migrateTheme({ terminalTheme: 'unknown' }), null);
  assert.equal(M.migrateTheme({ terminalTheme: 3 }), null);
  assert.equal(M.migrateTheme({}), null);
  assert.equal(M.migrateTheme(null), null);
  assert.equal(M.migrateTheme(['x']), null);
});

test('changedPatch is null when the trimmed value is the saved one', () => {
  assert.deepEqual(M.changedPatch('codexModel', ' m ', ''), { codexModel: 'm' });
  assert.equal(M.changedPatch('codexModel', ' m ', 'm'), null);
  assert.deepEqual(M.changedPatch('worktree', true, false), { worktree: true });
  assert.equal(M.changedPatch('permissionMode', null, undefined), null, 'null is undefined');
  assert.equal(M.changedPatch('disabledHarnesses', ['a', 'b'], ['b', 'a']), null);
  assert.deepEqual(M.changedPatch('disabledHarnesses', ['a'], ['a', 'b']), { disabledHarnesses: ['a'] });
  assert.deepEqual(M.changedPatch('disabledHarnesses', ['a', 'c'], ['a', 'b']), { disabledHarnesses: ['a', 'c'] });
  assert.deepEqual(M.changedPatch('editorPrefs.vim', true, false), { editorPrefs: { vim: true } });
  assert.equal(M.changedPatch('editorPrefs.vim', false, false), null);
  assert.throws(() => M.changedPatch('nope', 1, 2), /Unsupported setting: nope/);
});

test('editorPrefsSync migrates the window preferences once, then follows the saved ones', () => {
  const first = M.editorPrefsSync(null, { vim: true, minimap: 'x' });
  assert.deepEqual(first, { migrate: { minimap: true, stickyScroll: true, whitespace: false, usageHints: true, vim: true }, apply: {} });
  assert.deepEqual(M.editorPrefsSync({}, null).migrate, { minimap: true, stickyScroll: true, whitespace: false, usageHints: true, vim: false });
  assert.deepEqual(M.editorPrefsSync({ editorPrefs: 'x' }, {}).apply, {});
  const followed = M.editorPrefsSync({ editorPrefs: { vim: true, minimap: false, whitespace: 'x', stickyScroll: true } }, { vim: false, minimap: false, stickyScroll: true });
  assert.deepEqual(followed, { migrate: null, apply: { vim: true } });
});

test('the settings search finds titles first, then descriptions', () => {
  const entries = [
    { title: 'Dark Theme', description: 'colors' },
    { title: 'Font', description: 'dark text' },
    { title: 'Other', description: 'nothing' },
  ];
  assert.deepEqual(
    M.SEARCH_GROUPS.map((g) => g.key),
    ['titles', 'descriptions'],
  );
  assert.deepEqual(M.searchSettings(entries, 'dark'), { titles: [entries[0]], descriptions: [entries[1]] });
  assert.deepEqual(M.searchSettings(entries, 'dark colors'), { titles: [], descriptions: [entries[0]] });
  assert.deepEqual(M.searchSettings(entries, 'font text'), { titles: [], descriptions: [entries[1]] });
  assert.deepEqual(M.searchSettings(entries, '   '), { titles: [], descriptions: [] });
  assert.deepEqual(M.searchSettings(entries, undefined), { titles: [], descriptions: [] });
});

test('searchParts splits a text into matching and plain pieces', () => {
  assert.deepEqual(M.searchParts('Dark theme dark', 'dark'), [
    { text: 'Dark', match: true },
    { text: ' theme ', match: false },
    { text: 'dark', match: true },
  ]);
  assert.deepEqual(M.searchParts('abcdef', 'abc cde'), [
    { text: 'abc', match: true },
    { text: 'de', match: true },
    { text: 'f', match: false },
  ]);
  assert.deepEqual(M.searchParts('abcdef', 'bc abcdef'), [{ text: 'abcdef', match: true }], 'a word inside another');
  assert.deepEqual(M.searchParts('plain', ''), [{ text: 'plain', match: false }]);
  assert.deepEqual(M.searchParts('', 'x'), []);
});

test('searchWhere and searchStatus', () => {
  assert.equal(M.searchWhere('Application', 'Fonts'), 'Application › Fonts');
  assert.equal(M.searchWhere('Editor', 'editor'), 'Editor');
  assert.equal(M.searchWhere('Editor', ''), 'Editor');
  assert.equal(M.searchStatus('', 3), '');
  assert.equal(M.searchStatus(undefined, 3), '');
  assert.equal(M.searchStatus('  ', 3), '');
  assert.equal(M.searchStatus(' x ', 0), 'No setting matches “x”.');
  assert.equal(M.searchStatus('x', 1), '1 setting found');
  assert.equal(M.searchStatus('x', 4), '4 settings found');
});
