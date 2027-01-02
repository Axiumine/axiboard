// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a form keeps is what the user changed, and what cannot be read is said.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project } from '@axiboard/shared/remote/dto';
import { fieldsOf } from '../../../src/common/unknown-values';
import { VIEWS } from '../../src/views/sessions/index';
import { createFakeLink } from '../support/fake-link';
import { viewIn } from './support/pick';
import { renderView } from './support/screens';

const project: Project = { id: 'p1', name: 'Web', root: '/r/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };
const store = { 'get-session-states': [], 'get-session-notices': {}, 'get-confirmations': [], 'get-project-tree': { projects: [project] }, 'get-projects': [] };

test('another preset of a squad starts with its own CLI for each member, also after typing the goal', async () => {
  const presets = { one: [{ name: 'reviewer', cli: 'claude' }], two: [{ name: 'reviewer', cli: 'codex' }] };
  const harnesses = ['claude', 'codex'].map((id) => ({ id, label: id, enabled: true }));
  const link = createFakeLink({ ...store, 'get-squad-presets': { presets, clis: ['claude', 'codex'] }, 'get-harnesses': harnesses, 'start-squad': { sessions: [{}] } });
  const screen = await renderView(viewIn(VIEWS, 'sessions.squad'), { projectId: 'p1' }, link, { width: 100, height: 40 });
  // The first preset shown is one that is not there, so the first step right takes the first one.
  await screen.press('right');
  await screen.press('tab');
  await screen.type('Goal');
  await screen.press('shift+tab', 'right');
  await screen.press('ctrl+s');
  const spec = fieldsOf(link.callsOf('start-squad')[0]?.[0]);
  assert.equal(spec['presetId'], 'two');
  assert.deepEqual(spec['clis'], { reviewer: 'codex' });
  await screen.destroy();
});

test('a squad says of each CLI that would start with nothing to stop it in the folder of its track', async () => {
  // The preset the view opens on.
  const presets = {
    pair: [
      { name: 'lead', cli: 'claude' },
      { name: 'reviewer', cli: 'codex' },
    ],
  };
  const harnesses = ['claude', 'codex'].map((id) => ({ id, label: id, enabled: true }));
  const link = createFakeLink({
    ...store,
    'get-squad-presets': { presets, clis: ['claude', 'codex'] },
    'get-harnesses': harnesses,
    'get-schedule-context': { target: { projectPath: '/r/web' }, runtime: 'claude' },
    'get-effective-settings': { permissionMode: 'bypassPermissions' },
    'get-claude-accounts': { accounts: [] },
  });
  const screen = await renderView(viewIn(VIEWS, 'sessions.squad'), { projectId: 'p1' }, link, { width: 120, height: 40 });
  const frame = await screen.frame();
  assert.match(frame, /Claude starts in Bypass.*: it runs everything without asking\./);
  assert.doesNotMatch(frame, /Codex starts in/);
  await screen.destroy();
});
