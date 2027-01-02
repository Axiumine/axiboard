// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { test } from 'node:test';
import * as Program from '../../../src/views/knowledge/program';
import { editSetting } from '../../../src/views/knowledge/program-actions';
import { createFakeLink } from '../../support/fake-link';

const binary = {
  found: { version: '0.8.1', source: 'agents', path: '/opt/demo/cbm', ok: true },
  minimum: '0.6.0',
  latest: null,
  updateAvailable: false,
  pinned: '0.8.1',
  installDir: '/opt/demo/bin',
  canDownload: true,
};

const DONE = ['get-knowledge-config', 'set-knowledge-config', 'knowledge-download-binary', 'knowledge-restart', 'use-knowledge-program', 'knowledge-install-agents'] as const;
const engine = (answers: Parameters<typeof createFakeLink>[0] = {}) => createFakeLink({ ...Object.fromEntries(DONE.map((method) => [method, {}])), ...answers });

test('the program and its settings are read, saved, downloaded and started again', async () => {
  const link = engine({ 'get-knowledge-binary': { binary }, 'set-knowledge-config': { values: { auto_index: '1' } } });
  assert.deepEqual(await Program.readBinary(link), binary);
  await Program.readConfig(link);
  assert.deepEqual(await Program.saveConfig(link, 'auto_index', '1'), { auto_index: '1' });
  assert.equal(await Program.saveConfig(engine(), 'auto_index', '1'), null);
  await Program.download(link);
  await Program.restart(link);
  await Program.chooseProgram(link, '');
  await Program.agentsInstall(link);
  assert.deepEqual(link.callsOf('use-knowledge-program'), [['']]);
  assert.deepEqual(link.callsOf('knowledge-install-agents'), [[{ dryRun: false }]]);
});

test('the programs found are the choices', async () => {
  const programs = [{ path: '/opt/demo/cbm', version: '0.8.1', source: 'agents', ok: true, inUse: true }];
  const link = createFakeLink({ 'list-knowledge-programs': { programs } });
  assert.deepEqual(await Program.programChoices(link), [{ id: '/opt/demo/cbm', title: '✓ 0.8.1 · the one your agents use', detail: '/opt/demo/cbm' }]);
});

test('the installer’s dry run shows its output, even with an error', async () => {
  const preview = (answer: unknown) => Program.agentsPreview(createFakeLink({ 'knowledge-install-agents': answer }));
  assert.equal(await preview({ output: 'would add' }), 'would add');
  assert.equal(await preview({ output: 'half', error: 'failed' }), 'half');
  assert.equal(await preview({}), 'Nothing to change.');
  await assert.rejects(preview({ error: 'no program' }), /no program/);
});

test('the actions follow what was found', () => {
  const ids = (over: object) => Program.programActions({ ...binary, ...over }).map((a) => a.id);
  assert.deepEqual(ids({}), ['choose', 'restart', 'agents']);
  assert.deepEqual(ids({ found: null }), ['download', 'choose']);
  assert.deepEqual(ids({ found: null, canDownload: false }), ['choose']);
  assert.deepEqual(ids({ found: null, download: { step: 'verify', error: null } }), ['choose']);
  assert.deepEqual(ids({ found: { ...binary.found, ok: false, source: 'settings' } }), ['download', 'choose', 'default']);
  assert.match(Program.programActions({ ...binary, found: null })[0]?.title ?? '', /^Download and install 0\.8\.1$/);
  assert.match(Program.programActions({ ...binary, found: { ...binary.found, ok: false } })[0]?.title ?? '', /^Update to/);
});

test('the program in lines', () => {
  assert.deepEqual(Program.programLines(binary), ['0.8.1, the one your agents use', '/opt/demo/cbm']);
  const failed = Program.programLines({ ...binary, found: null, releasePage: 'https://example.com/r', download: { step: 'download', error: 'no network' } });
  assert.deepEqual(failed.slice(1), ['no network', 'Releases: https://example.com/r']);
});

test('CBM’s settings as rows, and the end of an edit', async () => {
  const config = { values: { auto_index: 'true' }, keys: { auto_index: 'bool', index_max_files: 'limit' } as const };
  const rows = Program.configRows(config);
  assert.deepEqual(
    rows.map((r) => [r.id, r.control, r.value]),
    [
      ['auto_index', 'switch', 'true'],
      ['index_max_files', 'field', ''],
    ],
  );
  assert.match(rows[1]?.title ?? '', /: off$/);
  assert.deepEqual(Program.configRows({ values: {}, keys: { auto_index: ['a', 'b'] } })[0]?.options, ['a', 'b']);
  const link = engine();
  assert.equal((await Program.commitConfig(link, config, 'auto_index', 'false')).saved, true);
  assert.deepEqual(link.callsOf('set-knowledge-config'), [['auto_index', 'false']]);
});

test('a setting with no sentence is typed all the same', async () => {
  const link = engine();
  const asked: unknown[] = [];
  const dialogs = { confirm: () => Promise.resolve(false), pick: () => Promise.resolve(null), notice: () => undefined, prompt: (question: unknown) => (asked.push(question), Promise.resolve(null)) };
  await editSetting({ link, dialogs }, { values: {}, keys: {} }, { id: 'index_max_files', title: 'Files', control: 'field', value: '5', options: [] });
  assert.deepEqual(asked, [{ title: 'index_max_files', label: '', verb: 'save', initial: '5' }]);
});

test('a written path makes a choice, and the Lens gives its two settings where it is', () => {
  assert.equal(Program.typedProgram('cbm'), null);
  assert.deepEqual(Program.typedProgram('/opt/demo/cbm'), { id: '/opt/demo/cbm', title: 'Use /opt/demo/cbm' });
  assert.equal(Program.typedProgram('~/bin/cbm')?.id, `${homedir()}/bin/cbm`);
  assert.deepEqual(Program.lensRows({ values: {}, keys: {} }), []);
  const rows = Program.lensRows({ values: { ui_enabled: 'true', ui_port: '9000' }, keys: { ui_enabled: 'bool' } });
  assert.deepEqual(
    rows.map((row) => [row.title, row.value]),
    [
      ['Lens: On', 'true'],
      ['Port: 9000', '9000'],
    ],
  );
});
