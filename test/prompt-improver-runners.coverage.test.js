// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const R = require(srcPaths.file('prompt-improver-runners'));

const line = (value) => JSON.stringify(value);

test('Claude: a line that is not JSON, or not the result, is skipped; the result says what it says', () => {
  const noise = ['{not json', line({ type: 'system' }), 'plain text'].join('\n');
  assert.deepEqual(R.parseClaude({ stdout: `${noise}\n${line({ type: 'result', subtype: 'success', result: 'Better.' })}` }), { text: 'Better.' });
  assert.deepEqual(R.parseClaude({ stdout: line({ type: 'result', subtype: 'success' }) }), { text: '' });
  assert.deepEqual(R.parseClaude({ stdout: line({ type: 'result', subtype: 'error_max_turns' }) }), { error: 'error_max_turns' });
  assert.deepEqual(R.parseClaude({ stdout: line({ type: 'result', is_error: true }) }), { error: 'Claude Code stopped with an error.' });
  assert.deepEqual(R.parseClaude({ stdout: line({ type: 'result', is_error: true, subtype: 'success', result: '\u001b[31mCredit gone\u001b[0m' }) }), { error: 'Credit gone' });
});

test('Claude: without a result, stderr says why, else the exit code, else that there was no answer', () => {
  assert.deepEqual(R.parseClaude({ stdout: noJson(), stderr: 'Error: login expired', code: 1 }), { error: 'login expired' });
  assert.deepEqual(R.parseClaude({ stdout: noJson(), code: 2 }), { error: 'Claude Code exited with code 2.' });
  assert.deepEqual(R.parseClaude({ stdout: noJson(), code: 0 }), { error: 'Claude Code gave back no answer.' });
  assert.deepEqual(R.parseClaude({}), { error: 'Claude Code gave back no answer.' });
});

function noJson() {
  return `${line({ type: 'system' })}\n{broken`;
}

test('Codex: the file is the answer only when the run succeeded; else stderr, the exit code or silence says why', () => {
  assert.deepEqual(R.parseCodex({ fileText: ' text ', code: 0 }), { text: ' text ' });
  assert.deepEqual(R.parseCodex({ fileText: '  ', stderr: 'permission denied', code: 0 }), { error: 'permission denied' });
  assert.deepEqual(R.parseCodex({ fileText: 'late', code: 3 }), { error: 'Codex exited with code 3.' });
  assert.deepEqual(R.parseCodex({ fileText: '', code: 0 }), { error: 'Codex gave back no answer.' });
  assert.deepEqual(R.parseCodex({}), { error: 'Codex gave back no answer.' });
});

test('OpenCode: only JSON lines are read; an error event names itself by its message, its data, its name, or says it stopped', () => {
  const stdout = (...events) => ['Welcome', '{not json', ...events.map(line)].join('\n');
  assert.deepEqual(R.parseOpencode({ stdout: stdout({ type: 'text', part: { text: 'one' } }, { type: 'text', part: { text: 7 } }, { type: 'step' }) }), { text: 'one' });
  assert.deepEqual(R.parseOpencode({ stdout: stdout({ type: 'error', error: { message: 'bad key' } }) }), { error: 'bad key' });
  assert.deepEqual(R.parseOpencode({ stdout: stdout({ type: 'error', part: { data: { message: 'from the part' } } }) }), { error: 'from the part' });
  assert.deepEqual(R.parseOpencode({ stdout: stdout({ type: 'error', error: { name: 'ProviderAuthError' } }) }), { error: 'ProviderAuthError' });
  assert.deepEqual(R.parseOpencode({ stdout: stdout({ type: 'error' }) }), { error: 'OpenCode stopped with an error.' });
  assert.deepEqual(R.parseOpencode({ stdout: stdout({ type: 'error', error: { message: 'm'.repeat(400) } }) }).error.length, 300);
});

test('OpenCode: with no text and no error event, stderr, the exit code or silence says why', () => {
  assert.deepEqual(R.parseOpencode({ stderr: 'Error: model not found', code: 1 }), { error: 'model not found' });
  assert.deepEqual(R.parseOpencode({ stdout: '', code: 4 }), { error: 'OpenCode exited with code 4.' });
  assert.deepEqual(R.parseOpencode({ stdout: '{"type":"step"}', code: 0 }), { error: 'OpenCode gave back no answer.' });
  assert.deepEqual(R.parseOpencode({}), { error: 'OpenCode gave back no answer.' });
});

test('a failure of a CLI the app does not know is named as it was given', () => {
  assert.match(R.failureMessage('mystery', { timedOut: true, timeoutSec: 5 }), /^mystery took longer than 5 s/);
  assert.match(R.failureMessage('mystery', { stderr: 'sh: not found: mystery' }), /^mystery was not found in your login shell/);
});
