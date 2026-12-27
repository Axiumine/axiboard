// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run asked for from elsewhere in the Actions view (tab/wanted-run.ts): the view opens on its page, over the one the user
// left, and who asked hears when GitHub has no such run any more.
// Run: npx vitest run src/renderer/views/actions/wired.wanted.test.tsx
import * as React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { installKit } from '../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../testing/actions-coverage-kit';
import { must } from '../../../../testing/must';
import { ActionsTabController, resetActionsTabState } from './tab/controller';
import { turnToPage } from './tab/mount';
import { wantedRuns } from './tab/wanted-run';
import { WiredActionsTab } from './wired';
import { PROJECT, SCENARIOS } from './wired-scenarios';

const REPO = must(PROJECT.folders[0]).path;
let kit: Kit;
const controller = React.createRef<ActionsTabController>();
const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
  });

async function open(results: Record<string, unknown> = {}): Promise<void> {
  kit = installKit(PROJECT, { ...must(SCENARIOS.flow).results, ...results });
  render(
    <div id="host">
      <WiredActionsTab project={PROJECT} body={document.body} controllerRef={controller} />
    </div>,
  );
  await settle();
}

beforeEach(() => {
  resetActionsTabState();
});
afterEach(() => {
  cleanup();
  resetActionsTabState();
  kit.restore();
});

test.each<[string, Record<string, unknown>, number]>([
  ['that is there', {}, 0],
  ['that GitHub has no more', { getActionsRun: () => Promise.resolve({ ok: false, error: 'Not Found', code: 'not-found' }) }, 1],
  ['that could not be read', { getActionsRun: () => Promise.resolve({ ok: false, error: 'No network.', code: 'network' }) }, 0],
])('a run %s: its page is shown, Back goes where the user was, and who asked hears of it once', async (_name, results, gone) => {
  const onGone = vi.fn();
  wantedRuns.want(PROJECT.id, REPO, { runId: 9001, onGone });
  turnToPage(PROJECT, REPO, { kind: 'run', runId: 9001, attempt: null, tab: 'summary' });
  await open(results);
  const { data } = must(must(controller.current).current());
  expect(data.page).toMatchObject({ kind: 'run', runId: 9001 });
  expect(data.stack).toEqual([expect.objectContaining({ kind: 'runs' })]);
  expect(onGone).toHaveBeenCalledTimes(gone);
  expect(wantedRuns.of(PROJECT.id, REPO)).toBeNull();
});

test('the page of another run, or of a job, says nothing of the one that was asked for', async () => {
  const onGone = vi.fn();
  wantedRuns.want(PROJECT.id, REPO, { runId: 1, onGone });
  turnToPage(PROJECT, REPO, { kind: 'job', runId: 9001, jobId: 7, attempt: null });
  await open();
  expect(wantedRuns.take(PROJECT.id, REPO)).toMatchObject({ runId: 1 });
  expect(onGone).not.toHaveBeenCalled();
});
