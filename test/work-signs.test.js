// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session at work last left behind (work-signs.ts): its transcripts on a real disk, its actions in the activity's tables.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { ActivityStore } = require(srcPaths.file('src/main/activity/store'));
const { createWorkSigns } = require(srcPaths.file('src/main/work-signs'));

const SINCE = Date.parse('2026-01-10T10:00:00.000Z');
const at = (minutes) => new Date(SINCE + minutes * 60_000).toISOString();

let dir;
let database;
let signsOf;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-signs-'));
  database = memoryDatabase();
  signsOf = createWorkSigns(database, () => ({ id: 'claude', transcriptPath: () => path.join(dir, 's1.jsonl') }));
  assert.equal(new ActivityStore(database).stamps().size, 0);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function transcript(name, minutes, meta) {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{}\n');
  fs.utimesSync(file, new Date(at(minutes)), new Date(at(minutes)));
  if (meta) fs.writeFileSync(file.replace('.jsonl', '.meta.json'), meta);
  const { lastInsertRowid } = database.prepare("INSERT INTO activity_files (path, sessionId, agent, stamp, head, \"offset\", state) VALUES (?, 's1', ?, '', '', 0, '')").run(file, name === 's1.jsonl' ? null : name);
  return { id: Number(lastInsertRowid), agent: name === 's1.jsonl' ? null : name };
}

let calls = 0;
function action({ id, agent }, minutes, { tool = 'Bash', state = 'open', target = 'npm test', gist = target } = {}) {
  database.prepare('INSERT INTO activity_actions (fileId, sessionId, agent, callId, at, tool, target, gist, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, 's1', agent, `c${calls++}`, at(minutes), tool, target, gist, state);
}
const read = () => signsOf({ sessionId: 's1', folder: 'f', projectPath: '/shop' }, SINCE);

test('with nothing written since the turn began, its start is the last sign', () => {
  assert.deepEqual(read(), { lastAt: SINCE, command: null });
  transcript('s1.jsonl', -5);
  assert.equal(read().lastAt, SINCE);
});

test("the last sign is the newest of the transcripts, the subagents' too, and of the actions", () => {
  const main = transcript('s1.jsonl', 2);
  assert.equal(read().lastAt, SINCE + 2 * 60_000);
  transcript('s1/subagents/agent-a.jsonl', 7);
  assert.equal(read().lastAt, SINCE + 7 * 60_000);
  action(main, 9, { tool: 'Read', state: 'ok' });
  assert.equal(read().lastAt, SINCE + 9 * 60_000);
});

test('the oldest shell command still open is the one that counts, on one short line', () => {
  const main = transcript('s1.jsonl', 2);
  action(main, -1, { target: 'before the turn' });
  action(main, 1, { tool: 'Agent', target: 'a subagent' });
  action(main, 2, { state: 'ok', target: 'done' });
  action(main, 3, { gist: null, target: `node  build.js\n${'x'.repeat(80)}` });
  action(main, 3.5, { target: 'second' });
  const { command } = read();
  assert.deepEqual([command.since, command.ofSubagent], [SINCE + 3 * 60_000, false]);
  assert.equal(command.command.length, 60);
  assert.match(command.command, /^node build\.js x+…$/);
});

test('a call that only looks open is not running: its agent went on, or its subagent is marked as ended', () => {
  const main = transcript('s1.jsonl', 2);
  action(main, 1, { target: 'cancelled' });
  action(main, 5, { tool: 'Read', state: 'ok' });
  const ended = transcript('s1/subagents/agent-a.jsonl', 2, '{"finished":true}');
  action(ended, 2, { target: 'of one that ended' });
  assert.equal(read().command, null);
  const works = transcript('s1/subagents/agent-b.jsonl', 2, '{}');
  action(works, 4, { target: 'sleep 9999' });
  assert.deepEqual(read().command, { command: 'sleep 9999', since: SINCE + 4 * 60_000, ofSubagent: true });
});

test('a subagent with no notes of its own is taken as at work', () => {
  transcript('s1.jsonl', 2);
  action(transcript('s1/subagents/agent-b.jsonl', 2), 4, { tool: 'PowerShell', target: 'Start-Sleep 99' });
  assert.equal(read().command.command, 'Start-Sleep 99');
});
