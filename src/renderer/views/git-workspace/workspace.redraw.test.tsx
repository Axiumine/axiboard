// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab drawn again by what changed outside it (redrawGitWorkspace), and what is dropped of an old ask when the History
// shows (workspace.ts).
// Run: npx vitest run src/renderer/views/git-workspace/workspace.redraw.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { gitGraphAsk } from '../git-graph/asked';
import * as GitGraphData from '../git-graph/data';
import { gitGraphState } from '../git-graph/state';
import { resetGitBars } from './bar-state';
import { redrawGitWorkspace, renderProjectGitWorkspace } from './workspace';
import { wireGit } from '../../app/wire/git';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';

wireProjectPage();
wireProjects();

let projects = 0;
let id = '';
/** What the History was asked to open each time it was drawn. */
let drawn: unknown[] = [];

beforeEach(() => {
  id = `ws-redraw-${++projects}`;
  drawn = [];
  Object.assign(window, { api: { getProjectForges: () => Promise.resolve({ ok: true, repositories: [] }) } });
  vi.spyOn(GitGraphData, 'renderProjectGitGraphTab').mockImplementation(({ id: project }) => {
    drawn.push(gitGraphState(project).pendingFocusHash);
  });
  // The wiring takes each view's draw as it is when it runs.
  wireGit();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetGitBars();
  Reflect.deleteProperty(window, 'api');
  document.body.replaceChildren();
});

test('the tab is drawn again only while it is on the page with this project, and not once another tab took its body', () => {
  redrawGitWorkspace(id);
  const body = document.createElement('div');
  renderProjectGitWorkspace({ id }, body);
  redrawGitWorkspace(id);
  expect(drawn).toHaveLength(1);
  document.body.append(body);
  redrawGitWorkspace('another');
  expect(drawn).toHaveLength(1);
  redrawGitWorkspace(id);
  expect(drawn).toHaveLength(2);
  body.className = 'ws-body';
  redrawGitWorkspace(id);
  expect(drawn).toHaveLength(2);
});

test('a commit asked of the History a minute ago or more is not opened when it shows', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 });
  for (const wait of [59_999, 60_000]) {
    gitGraphAsk(gitGraphState(id), { pendingFocusHash: 'c1' });
    vi.setSystemTime(Date.now() + wait);
    renderProjectGitWorkspace({ id }, document.createElement('div'));
  }
  expect(drawn).toEqual(['c1', null]);
});
