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
const { onScheduleAgent } = require(srcPaths.file('src/main/schedules/agent.ts'));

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

test('a task takes only an agent that can start, with what it may do today', () => {
  const t = setup();
  try {
    const profile = { name: 'Scout', cli: 'claude', status: 'active', approved: true, permissions: { permissionMode: 'plan' }, toolGroups: null };
    onScheduleAgent((id) => ({ a: profile, old: { ...profile, status: 'archived' } })[id] ?? null);
    const spec = { name: 'Daily', prompt: 'x', cwd: t.root, every: 'day', atHour: 9 };
    assert.match(projects.createSchedule({ ...spec, agentProfileId: 'old' }).error, /archived/);
    assert.deepEqual(projects.listSchedules(), []);
    const { schedule } = projects.createSchedule(spec);
    assert.match(projects.updateSchedule(schedule.id, { agentProfileId: 'gone', name: 'Other' }).error, /deleted/);
    assert.equal(projects.listSchedules()[0].name, 'Daily', 'a refused patch saves nothing');
    const patches = [];
    const write = t.db.updateSchedule;
    t.db.updateSchedule = (id, patch) => {
      patches.push(patch);
      return write(id, patch);
    };
    assert.equal(projects.updateSchedule(schedule.id, { agentProfileId: 'a' }).ok, true);
    assert.equal(patches[0].agentProfileId, 'a');
    assert.deepEqual(JSON.parse(patches[0].agentApproval), { by: 'user', permissions: { permissionMode: 'plan' }, toolLimit: null });
    assert.equal(projects.updateSchedule(schedule.id, { agentProfileId: '' }).ok, true);
    assert.deepEqual(patches[1], { agentProfileId: null, agentApproval: null });
  } finally {
    onScheduleAgent(() => null);
    t.cleanup();
  }
});
