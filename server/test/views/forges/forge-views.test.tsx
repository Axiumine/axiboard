// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The views GitHub and GitLab offer, and their issue pages with the engine's answers.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ViewDefinition } from '../../../src/ui/contract';
import { VIEWS as GITHUB } from '../../../src/views/github/index';
import { VIEWS as GITLAB } from '../../../src/views/gitlab/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { renderView, type Rendered } from '../../support/render-view';

async function show(t: TestContext, views: readonly ViewDefinition[], id: string, link: FakeLink): Promise<Rendered> {
  const view = views.find((one) => one.id === id);
  assert.ok(view);
  const screen = await renderView(view, { projectId: 'p1' }, link);
  t.after(() => screen.destroy());
  return screen;
}

const FORGES = forgesAnswer([{ path: '/work/repo', github: true, gitlab: true }]);

test('each service offers its views of a project', () => {
  assert.deepEqual(
    [...GITHUB, ...GITLAB].map((view) => [view.id, view.scope, view.needs]),
    [
      ['github.pulls', 'project', 'get-pull-requests'],
      ['github.issues', 'project', 'get-issues'],
      ['github.actions', 'project', 'get-actions-runs'],
      ['gitlab.mrs', 'project', 'get-gitlab-merge-requests'],
      ['gitlab.issues', 'project', 'get-gitlab-issues'],
      ['gitlab.pipelines', 'project', 'get-gitlab-pipelines'],
    ],
  );
});

test('the issues of GitHub are read with its methods', async (t) => {
  const link = createFakeLink({ 'get-project-forges': FORGES, 'get-issues': { ok: true, openCount: 0 } });
  const screen = await show(t, GITHUB, 'github.issues', link);
  const frame = await screen.frame();
  assert.match(frame, /0 open/);
  assert.match(frame, /No issues\./);
});

test('the issues of GitLab are read with its methods', async (t) => {
  const link = createFakeLink({ 'get-project-forges': FORGES, 'get-gitlab-issues': { ok: true, items: [], nextPage: null, openCount: 0, closedCount: 3 } });
  const screen = await show(t, GITLAB, 'gitlab.issues', link);
  assert.match(await screen.frame(), /0 open, 3 closed/);
});
