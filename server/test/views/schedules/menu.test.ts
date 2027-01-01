// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new scheduled task from the menu of a project and of one of its tracks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project } from '@axiboard/shared/remote/dto';
import { scheduleMenuItems } from '../../../src/views/schedules/menu';
import { tracksMenu } from '../../../src/views/sessions/project-parts';
import { PROJECT } from '../fixtures';
import { fakeDeps } from '../support/fakes';

const project: Project = { ...PROJECT, tracks: [{ id: 't1', name: 'Docs', status: 'active', cwd: null, cli: null, sessions: [] }] };

test('a track’s menu makes a task that starts its sessions on the track', async () => {
  const deps = fakeDeps({}, ['t1', 'new-schedule']);
  await tracksMenu(deps, project);
  assert.deepEqual(deps.navigation.opened, [{ viewId: 'schedules.edit-project', target: { projectId: 'p1', focusOn: { track: 't1' } } }]);
});

test('a computer with no scheduled tasks offers none', async () => {
  const deps = fakeDeps({}, ['t1', null], { missing: ['list-schedules'] });
  await tracksMenu(deps, project);
  assert.deepEqual(scheduleMenuItems(deps, { path: '/work/harbor', projectId: 'p1' }), []);
  assert.equal(deps.navigation.opened.length, 0);
});
