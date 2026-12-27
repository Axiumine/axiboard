// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whose sessions are read into the activity (src/main/activity/scan.ts), and what
// becomes of them when their project goes (src/main/activity/forget.ts): only
// those of a project, and never again those of one that was deleted. On the
// app's own database: maintenance-project.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { activityDb, plain } = require('../testing/activity-rig');
const paths = require('../testing/paths');

const { ActivityScan } = require(paths.file('src/main/activity/scan'));
const { forgetGone, giveUpProject, hasGone, keepSince } = require(paths.file('src/main/activity/forget'));

const callLine = (id, second) => {
  const line = { type: 'assistant', timestamp: `2026-12-01T10:00:0${second}.000Z`, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } }] } };
  return `${JSON.stringify(line)}\n`;
};

/** One transcript, read into a store of its own, whose projects a test changes. */
function world(t, lines) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'activity-forget-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 's1.jsonl');
  fs.writeFileSync(file, lines.join(''));
  const { database, store } = activityDb();
  const projects = [];
  const scan = new ActivityScan({
    store,
    getHarness: () => ({ id: 'claude', available: () => false, transcriptPath: (row) => row.sessionFile }),
    rest: async () => undefined,
    log: console,
    db: { listProjects: () => projects, getAllMeta: () => new Map(), getAllCached: () => [{ sessionId: 's1', folder: 'f', projectPath: dir, runtime: 'claude', sessionFile: file }] },
  });
  const read = () => {
    scan.note();
    return scan.work(1000);
  };
  const count = (table) => plain(database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).n;
  return { dir, file, database, projects, read, count };
}

test('a session is read from its start once a project has it, and no more once the project is gone', async (t) => {
  const { dir, file, database, projects, read, count } = world(t, [callLine('a', 1)]);
  assert.deepEqual(await read(), { read: 0, left: 0 });
  assert.equal(count('activity_files'), 0);

  projects.push({ id: 'p1', root: dir });
  assert.deepEqual(await read(), { read: 1, left: 0 });
  assert.equal(count('activity_actions'), 1);

  projects.pop();
  giveUpProject(database, 'p1', ['s1']);
  assert.equal(hasGone(database), true);
  await forgetGone(database, async () => undefined);
  assert.equal(hasGone(database), false);
  fs.appendFileSync(file, callLine('b', 2));
  await read();
  for (const table of ['activity_actions', 'activity_files', 'activity_sessions']) assert.equal(count(table), 0, table);

  projects.push({ id: 'p2', root: dir });
  await read();
  assert.equal(count('activity_actions'), 2, 'a new project over the same folder has what is still in the transcripts');
});

test('what was deleted of the past does not come back when a transcript is read again from its start', async (t) => {
  const { dir, database, projects, read } = world(t, [callLine('a', 1), callLine('b', 2), callLine('c', 3)]);
  projects.push({ id: 'p1', root: dir });
  keepSince(database, 'p1', '2026-12-01T10:00:02.000Z');
  keepSince(database, 'p1', '2026-12-01T10:00:01.000Z');
  const calls = () => plain(database.prepare('SELECT callId FROM activity_actions ORDER BY at').all()).map(({ callId }) => callId);
  await read();
  assert.deepEqual(calls(), ['b', 'c'], 'the latest day chosen counts');
  // As when a new version reads the transcripts in another way.
  database.exec('DELETE FROM activity_files; DELETE FROM activity_actions');
  await read();
  assert.deepEqual(calls(), ['b', 'c']);
});
