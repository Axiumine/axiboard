// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session writes about scheduled tasks: a schedule file it puts in a
// folder arrives off and the user is told, and its prompt is sent as text.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const srcPaths = require('../testing/paths');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));
const { createSchedules } = require(srcPaths.file('app/schedule-wiring'));
const { createAgentPrompts } = require(srcPaths.file('src/main/schedules/agent-prompts'));

function wired() {
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY, lastRunAt TEXT, lastSessionId TEXT)');
  const fixture = setup({ database });
  const sent = [];
  createSchedules({
    activeSessions: new Map(),
    addSink: () => {},
    db: Object.assign(fixture.db, { database }),
    projects,
    emit: () => {},
    windowReady: () => false,
    log: { info() {}, warn() {}, error() {} },
    env: {},
    notify: () => {},
    notifications: { send: (...args) => sent.push(args) },
  });
  const file = (name) => {
    const filePath = path.join(fixture.root, `schedule-${name}.md`);
    fs.writeFileSync(filePath, 'Do it.');
    return { filePath, projectPath: fixture.root, cron: '0 9 * * *' };
  };
  return { ...fixture, database, sent, file };
}

test('schedule files arrive off, and the user is told which', () => {
  const t = wired();
  try {
    projects.importLegacySchedules([t.file('digest')]);
    assert.equal(projects.listSchedules()[0].enabled, false);
    projects.importLegacySchedules([t.file('digest'), t.file('build'), t.file('news')]);
    assert.deepEqual(
      t.sent.map(([from, note, options]) => [from, note.kind, note.title, note.body, options]),
      [
        ['', 'agent', 'A new scheduled task is off', 'Axiboard found "digest" in a schedule file. Turn it on in the scheduled tasks to let it run.', { always: true }],
        ['', 'agent', '2 new scheduled tasks are off', 'Axiboard found "build", "news" in schedule files. Turn them on in the scheduled tasks to let them run.', { always: true }],
      ],
    );
  } finally {
    t.cleanup();
  }
});

test('a prompt a session wrote is sent as text, until the user writes another', () => {
  const t = wired();
  try {
    const { schedule } = projects.createSchedule({ name: 'x', prompt: '/clear', cwd: t.root, every: 'hour' });
    assert.equal(projects.resolveScheduleLaunch(schedule.id).schedule.prompt, '/clear');
    createAgentPrompts(t.database).mark(schedule.id, '/clear');
    assert.equal(projects.resolveScheduleLaunch(schedule.id).schedule.prompt, 'Task:\n/clear');
    projects.updateSchedule(schedule.id, { prompt: '/review' });
    assert.equal(projects.resolveScheduleLaunch(schedule.id).schedule.prompt, '/review');
  } finally {
    t.cleanup();
  }
});
