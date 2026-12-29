// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Node Knowledge's settings on the phone and in the terminal (shared/knowledge-config-model).
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/src/knowledge-config-model.ts');

const bin = (over) => ({
  found: { version: '0.8.1', source: 'agents', path: '/opt/demo/codebase-memory-mcp', ok: true },
  minimum: '0.6.0',
  latest: null,
  updateAvailable: false,
  pinned: '0.8.1',
  installDir: '/opt/demo/bin',
  canDownload: true,
  ...over,
});

test('a boolean is a switch, a list of values chips, anything else a field', () => {
  assert.equal(M.knowledgeControl('bool'), 'switch');
  assert.equal(M.knowledgeControl(['auto', 'on', 'off']), 'chips');
  for (const kind of ['limit', 'number', 'count', undefined]) assert.equal(M.knowledgeControl(kind), 'field');
});

test('the fields keep the catalog order, only the keys listed, and never the Lens', () => {
  const keys = { ui_port: 'port', ui_enabled: 'bool', index_max_files: 'limit', auto_index: 'bool' };
  assert.deepEqual(
    M.knowledgeFields(keys).map((f) => f.key),
    ['auto_index', 'index_max_files'],
  );
});

test('the program in words: version, source and path; too old and a newer one; not found', () => {
  assert.deepEqual(M.binaryText(bin()), { summary: '0.8.1, the one your agents use', problem: null, newer: null, path: '/opt/demo/codebase-memory-mcp' });
  const old = M.binaryText(bin({ found: { version: '0.5.0', source: 'installed', path: '/opt/demo/cbm', ok: false }, latest: '0.9.0', updateAvailable: true }));
  assert.deepEqual([old.summary, old.problem, old.newer], ['0.5.0, installed on this computer', 'too old: 0.6.0 or later', '0.9.0 is out']);
  assert.equal(M.binaryText(bin({ found: { version: '1.0.0', source: 'elsewhere', path: '/p', ok: true } })).summary, '1.0.0, ');
  assert.equal(M.binaryText(bin({ found: null })).summary, 'Not found. The Node Knowledge tab can download 0.8.1 into /opt/demo/bin.');
  assert.equal(M.binaryText(bin({ found: null, pinned: '', installDir: '' })).summary, 'Not found. The Node Knowledge tab can download  into .');
});

test('the steps of a download, and a program as a choice', () => {
  assert.deepEqual(Object.keys(M.PROGRAM_STEPS), ['download', 'verify', 'install']);
  assert.equal(M.downloadStep(undefined), null);
  assert.equal(M.downloadStep({ step: 'verify', error: null }), 'Checking the download…');
  assert.equal(M.downloadStep({ step: 'other', error: null }), 'Working…');
  assert.equal(M.downloadStep({ step: 'download', error: 'no network' }), null);
  const program = { path: '/p', version: '0.8.1', source: 'agents', ok: true, inUse: true };
  assert.equal(M.programLabel(program), '✓ 0.8.1 · the one your agents use');
  assert.equal(M.programLabel({ ...program, inUse: false, ok: false, source: 'elsewhere' }), '0.8.1 · elsewhere · too old');
});

/** Ends an edit, and says what was sent to be saved. */
const commit = async (edit, answer) => {
  const sent = [];
  const result = await M.commitKnowledgeField(edit, async (key, value) => {
    sent.push([key, value]);
    if (answer instanceof Error || typeof answer === 'string') throw answer;
    return answer;
  });
  return { result, sent };
};

const edit = (kind, raw, saved) => ({ key: 'k', kind, raw, saved });

test('an empty value is refused with the computer’s words, and nothing is sent', async () => {
  assert.deepEqual(await commit(edit('limit', '  ', '5000')), { result: { saved: false, error: 'k takes a whole number or off' }, sent: [] });
  assert.deepEqual(await commit(edit('count', '', '50000')), { result: { saved: false, error: 'k takes a whole number' }, sent: [] });
});

test('an unchanged value sends nothing and says nothing', async () => {
  for (const one of [edit('count', ' 50000 ', '50000'), edit('limit', '', undefined), edit('limit', 'off', undefined)]) {
    assert.deepEqual(await commit(one), { result: { saved: false, error: null }, sent: [] });
  }
});

test('a changed value is saved, and the settings read after it come back', async () => {
  assert.deepEqual(await commit(edit('limit', ' off ', '5000')), { result: { saved: true, error: null }, sent: [['k', 'off']] });
  assert.deepEqual((await commit(edit('count', '12', ''), { k: '12' })).result, { saved: true, error: null, values: { k: '12' } });
});

test('a refused value gives the reason', async () => {
  assert.deepEqual((await commit(edit('limit', 'abc', '5'), new Error('no such number'))).result, { saved: false, error: 'no such number' });
  assert.deepEqual((await commit(edit('limit', 'abc', '5'), 'x')).result, { saved: false, error: 'Not saved' });
});

test('a field shows the value saved, the one in force when nothing was, and is left alone while typed in', () => {
  const after = M.knowledgeTextAfterSave;
  assert.equal(after('k', { saved: true, error: null, values: { k: '7' } }, '50000', false), '7');
  assert.equal(after('k', { saved: true, error: null, values: {} }, '5000', false), '');
  assert.equal(after('k', { saved: false, error: 'no' }, '5000', false), '5000');
  assert.equal(after('k', { saved: true, error: null, values: { k: '9' } }, '5000', true), null);
});
