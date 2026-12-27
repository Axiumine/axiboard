// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks behind projects.js: where one runs, and what a save that changes nothing does.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

test('a task runs in its track folder, then the project default, then the project folder', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Places' });
    const [fallback, own] = ['fallback', 'own'].map((name) => path.join(project.root, name));
    for (const dir of [fallback, own]) fs.mkdirSync(dir);
    const track = projects.createTrack(project.id, { name: 'Own', cwd: own, cli: 'codex' }).track;
    const where = (row) => {
      const { target, runtime } = projects.resolveScheduleContext(row);
      return [target.projectPath, runtime];
    };
    assert.deepEqual(where({ projectId: project.id }), [project.root, 'claude']);
    projects.updateProject(project.id, { defaultCwd: fallback });
    assert.deepEqual(where({ projectId: project.id }), [fallback, 'claude']);
    assert.deepEqual(where({ projectId: project.id, trackId: track.id }), [own, 'codex']);
    assert.deepEqual(where({ projectId: project.id, trackId: track.id, cli: 'opencode' }), [own, 'opencode']);
  } finally {
    t.cleanup();
  }
});

test('a save with no patch changes nothing and tells nobody', () => {
  const t = setup();
  try {
    const { schedule } = projects.createSchedule({ name: 'Daily', prompt: 'x', cwd: t.root, every: 'day', atHour: 9 });
    const told = t.notifications();
    assert.deepEqual(projects.updateSchedule(schedule.id), { ok: true, schedule });
    assert.equal(t.notifications(), told);
  } finally {
    t.cleanup();
  }
});
