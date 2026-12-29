// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/installers-text.ts: the installers as the phone app and the terminal interface show them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const M = require(paths.file('shared/src/installers-text'));

const entry = { id: 'a', url: 'https://example.org/a', name: 'Alpha', owner: 'ann', description: 'Does things.', category: 'Tools', origin: 'default' };
const other = { ...entry, id: 'b', name: 'Beta', category: 'Agents', origin: 'own' };
const run = { status: 'installed', cli: 'codex', folder: 'demo', summary: 'Done.', startedAt: 0, endedAt: 0 };
const settings = { engine: 'session', timeoutMin: 15 };

test('the categories in order, and the entries every word of the search is in', () => {
  assert.deepEqual(M.categoriesOf([entry, other, entry]), ['Agents', 'Tools']);
  assert.deepEqual(M.filterInstallers([entry, other], ' ', ''), [entry, other]);
  assert.deepEqual(M.filterInstallers([entry, other], 'ALPHA ann', ''), [entry]);
  assert.deepEqual(M.filterInstallers([entry, other], 'alpha', 'Agents'), []);
  assert.equal(M.installerText(entry), 'Alpha ann Tools Does things.');
  assert.equal(M.noInstallers(2), 'Nothing matches.');
  assert.equal(M.noInstallers(0), 'No installers. Restore the defaults below.');
});

test('the CLI an install goes by', () => {
  assert.equal(M.sessionInstallCli('opencode'), 'opencode');
  assert.equal(M.sessionInstallCli('terminal'), 'claude');
  assert.equal(M.installEngine(settings, 'codex'), 'codex');
  assert.equal(M.installEngine({ engine: 'claude' }, 'codex'), 'claude');
  assert.deepEqual(M.INSTALLER_CLIS.map(M.installerCliName), ['Claude Code', 'Codex', 'OpenCode']);
  assert.equal(M.installerCliName('other'), 'other');
});

test('how a run is said', () => {
  assert.equal(M.runWords('running').badge, 'Installing…');
  assert.deepEqual(M.runWords('new'), { words: 'new' });
  assert.equal(M.runDetail({ ...run, endedAt: null, summary: '' }), 'Installed');
  assert.equal(M.runDetail(run), `Installed · ${new Date(0).toLocaleString()} · Codex · demo\nDone.`);
  assert.deepEqual([undefined, { status: 'waiting' }, { status: 'running' }, run].map(M.isInstalling), [false, true, true, false]);
  assert.deepEqual([undefined, { status: 'already' }, run].map(M.isInstalled), [false, true, true]);
});

test('what is asked before anything runs or is lost', () => {
  assert.equal(M.runHereQuestion(entry, 'terminal').text, 'The install prompt is typed in this session and sent. Claude Code follows the steps of https://example.org/a.');
  const fresh = M.backgroundQuestion(entry, { runs: {}, settings }, 'codex');
  assert.deepEqual([fresh.title, fresh.yes], ['Install Alpha in the background?', 'Install']);
  assert.equal(fresh.text, "Codex follows the steps of https://example.org/a in this session's folder, on the computer, out of sight and with every permission given. It cannot ask you anything. It is stopped after 15 minutes.");
  assert.equal(M.backgroundQuestion(entry, { runs: { a: run }, settings }, 'codex').yes, 'Update');
  assert.equal(M.deleteQuestion(entry).text, 'Restore defaults brings it back.');
  assert.equal(M.deleteQuestion(other).text, 'It cannot be brought back.');
  assert.equal(M.RESTORE_QUESTION.danger, true);
  assert.equal(M.INSTALL_SCOPES.length, 3);
  assert.deepEqual(M.INSTALL_TIMEOUTS, [5, 15, 30, 60]);
});

test('what an export and an import say', () => {
  assert.equal(M.exportedText(2), '2 exported.');
  assert.equal(M.importedText({ added: 2, duplicates: 1, invalid: 0 }), '2 added, 1 already in the list.');
  assert.equal(M.importedText({ added: 0, duplicates: 0, invalid: 3 }), '0 added, 3 not valid.');
});
