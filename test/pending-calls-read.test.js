// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pending-calls-read.ts: the tool calls of the turn in progress that have no result, from the end of a transcript.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readPendingCalls } = require(srcPaths.file('pending-calls-read'));

const said = (text) => ({ type: 'user', message: { content: text } });
const call = (id, command, more = {}) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] }, ...more });
const result = (id) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });

async function read(entries) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-pending-'));
  const file = path.join(folder, 'session.jsonl');
  fs.writeFileSync(file, entries.map((entry) => JSON.stringify(entry) + '\n').join(''));
  try {
    return (await readPendingCalls({ transcriptPath: () => file, toViewerEntries: (all) => all }, {})).map(({ id, input }) => [id, input.command]);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

test('those with no result, since the user last wrote, and none of a subagent', async () => {
  assert.deepEqual(await read([said('one'), call('old', 'sleep 1'), said('two'), call('a', 'ls'), result('a'), call('b', 'npm test'), call('sub', 'pwd', { isSidechain: true })]), [['b', 'npm test']]);
  assert.deepEqual(await read([said('one'), call('a', 'ls'), result('a')]), []);
  assert.deepEqual(await read([]), []);
});

test('a long transcript is read from its end, and only as far as it takes', async () => {
  const filler = Array.from({ length: 3000 }, (_, i) => [call(`f${i}`, 'x'.repeat(300)), result(`f${i}`)]).flat();
  assert.deepEqual(await read([said('go'), ...filler, call('last', 'npm test')]), [['last', 'npm test']]);
  assert.deepEqual(await read([...filler, said('stop'), call('last', 'ls')]), [['last', 'ls']]);
});

test('calls with much text are read further back, until the turn says enough', async () => {
  const long = 'x'.repeat(40 * 1024);
  const calls = Array.from({ length: 12 }, (_, i) => call(`big${i}`, long));
  assert.equal((await read([said('go'), ...calls])).length, 12);
  assert.equal((await read([...calls.slice(0, 2), said('go'), call('end', long), ...calls.slice(2, 3)])).length, 2);
});
