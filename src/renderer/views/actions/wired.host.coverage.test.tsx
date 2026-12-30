// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tab gives the run page to ask of it (the RunHost of wired.tsx), called one by one with the page standing
// in for RunView; the readings of the pages' hooks; and the workflow file under a run, before its run is read.
// Run: npx vitest run src/renderer/views/actions/wired.host.coverage.test.tsx
import { callArg, callsOf, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import * as React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installKit } from '../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../testing/actions-coverage-kit';
import { ActionsTabController, actRepoData, resetActionsTabState } from './tab/controller';
import { kept } from './kept';
import type { RepoData } from './tab/types';
import type { RunAnswer, RunHost, RunViewProps } from './run/types';
import { ACTIONS_HOOKS, WiredActionsTab, renderActionsPage } from './wired';
import { PROJECT, SCENARIOS } from './wired-scenarios';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

// The run page, as far as the tab is concerned: it keeps the props it was given.
const shown: { props: RunViewProps | null } = { props: null };
vi.mock('./run/RunView', () => ({
  RunView: (props: RunViewProps) => {
    shown.props = props;
    return <div data-testid="run-view" />;
  },
}));

let kit: Kit;
let controller: ActionsTabController;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
  });
const data = (): RepoData => must(controller.current(), 'the repository').data;
const host = (): RunHost => must(shown.props, 'the run page').host;
const RUN = { id: 900, number: 42, title: 'Fix', workflow: 'CI', path: '.github/workflows/ci.yml', event: 'push', status: 'completed', conclusion: 'success', sha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', url: 'https://github.com/acme/widgets/actions/runs/900' };
const answer = (extra: Partial<RunAnswer> = {}): RunAnswer => ({ ok: true, run: RUN, jobs: [], workflow: { jobs: [] }, ...extra });

/** The tab open on a run page (RunView is the stand-in), the workflows read. */
async function openRun(tab = 'summary') {
  kit = installKit(PROJECT, must(SCENARIOS.flow).results);
  const ref = React.createRef<ActionsTabController>();
  render(<WiredActionsTab project={PROJECT} body={document.body} controllerRef={ref} />);
  await settle();
  controller = must(ref.current, 'the controller');
  act(() => {
    controller.go({ kind: 'run', runId: 900, attempt: null, tab });
  });
  await settle();
}

beforeEach(() => {
  resetActionsTabState();
  shown.props = null;
});
afterEach(() => {
  cleanup();
  resetActionsTabState();
  kit.restore();
  vi.useRealTimers();
});

describe('the host of the run page', () => {
  test('a tab of the run changes the page in place, anything else goes through the tab', async () => {
    await openRun();
    expect(shown.props?.page).toMatchObject({ kind: 'run', runId: 900 });
    act(() => {
      host().go({ kind: 'run', runId: 900, attempt: null, tab: 'usage' });
    });
    expect(data().page).toMatchObject({ kind: 'run', tab: 'usage' });
    const stack = data().stack.length;
    act(() => {
      host().go({ kind: 'job', runId: 900, jobId: 7, attempt: null });
    });
    expect(data().page).toMatchObject({ kind: 'job', jobId: 7 });
    expect(data().stack).toHaveLength(stack + 1);
    act(() => {
      host().go({ kind: 'run', runId: 900, attempt: 2, tab: 'summary' }, { replace: true });
    });
    expect(data().page).toMatchObject({ kind: 'run', attempt: 2 });
    expect(data().stack).toHaveLength(stack + 1);
    act(() => {
      host().back();
    });
    expect(data().stack).toHaveLength(stack);
  });

  test('a tab of a run asked for after the page moved on changes nothing', async () => {
    await openRun();
    const stale = host();
    act(() => {
      controller.go({ kind: 'caches' });
    });
    act(() => {
      stale.go({ kind: 'run', runId: 900, attempt: null, tab: 'usage' });
    });
    expect(data().page.kind).toBe('caches');
  });

  test("the workflow tab reads the file at the run's commit, unless GitHub runs the workflow or it was read", async () => {
    await openRun();
    const entry = (extra: Partial<RunAnswer>) => ({ data: answer(extra), error: null, errorCode: null, loading: false, request: 1 });
    data().extra.set('run:900@', entry({}));
    act(() => {
      host().go({ kind: 'run', runId: 900, attempt: null, tab: 'workflow' });
    });
    await settle();
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
    expect(callArg(kit.api.getActionsWorkflowFile, 0, 2)).toMatchObject({ path: RUN.path, ref: RUN.sha });
    // Read once: asking again does not read again.
    act(() => {
      host().go({ kind: 'run', runId: 900, attempt: null, tab: 'workflow' });
    });
    await settle();
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
    data().files.clear();
    data().extra.set('run:900@', entry({ workflow: { jobs: [], dynamic: true } }));
    act(() => {
      host().go({ kind: 'run', runId: 900, attempt: null, tab: 'workflow' });
    });
    await settle();
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
    // A file being read is not asked for again.
    data().extra.set('run:900@', entry({}));
    data().files.set(`${RUN.path}@${RUN.sha}`, { data: null, error: null, errorCode: null, loading: true, loadedAt: 0, request: 0 });
    act(() => {
      host().go({ kind: 'run', runId: 900, attempt: null, tab: 'workflow' });
    });
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
    // The page is not asked about a run it has no entry for.
    data().extra.delete('run:900@');
    act(() => {
      host().go({ kind: 'run', runId: 900, attempt: null, tab: 'workflow' });
    });
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
  });

  test('the notice, the web pages, the menus, the rate and the dialogs belong to the tab', async () => {
    await openRun();
    host().notice({ kind: 'ok', text: 'Saved' });
    expect(controller.state.notice).toEqual({ kind: 'ok', text: 'Saved' });
    host().notice(null);
    expect(controller.state.notice).toBeNull();
    host().openWeb('https://example.com/x', 'X');
    expect(kit.web).toEqual([{ url: 'https://example.com/x', title: 'X' }]);
    const anchor = document.createElement('button');
    host().menu([{ label: 'One' }], anchor);
    expect(kit.menus.at(-1)).toEqual([{ label: 'One' }]);
    host().rate?.({ remaining: 1234 });
    expect(data().rate).toEqual({ remaining: 1234 });
    host().dialog?.(true);
    expect(controller.state.dialogOpen).toBe(true);
    host().dialog?.(false);
    expect(controller.state.dialogOpen).toBe(false);
    const version = controller.getVersion();
    host().changed?.();
    expect(controller.getVersion()).toBe(version + 1);
  });

  test("re-running opens the tab's dialog, trying again reads again, and an edit is read again soon", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openRun();
    act(() => {
      host().rerunDialog?.(RUN, { failedOnly: true });
    });
    expect(document.querySelector('.gg-dialog-overlay')).not.toBeNull();
    const before = callsOf(kit.api.getActionsWorkflows).length;
    host().retry?.();
    expect(callsOf(kit.api.getActionsWorkflows)).toHaveLength(before + 1);
    const runs = callsOf(kit.api.getActionsRuns).length;
    host().refreshSoon?.();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2600);
    });
    expect(callsOf(kit.api.getActionsRuns).length).toBeGreaterThanOrEqual(runs);
  });

  test('a run that was read on the workflow tab asks for its file, other readings only for the next poll', async () => {
    await openRun('workflow');
    const dynamic = answer({ workflow: { jobs: [], dynamic: true } });
    host().loaded?.('run', dynamic);
    host().loaded?.('job', null);
    host().loaded?.('run', null);
    expect(kit.api.getActionsWorkflowFile).not.toHaveBeenCalled();
    host().loaded?.('run', answer());
    await settle();
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
    act(() => {
      controller.go({ kind: 'run', runId: 900, attempt: null, tab: 'summary' });
    });
    host().loaded?.('run', answer());
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
    act(() => {
      controller.go({ kind: 'job', runId: 900, jobId: 7, attempt: null });
    });
    host().loaded?.('run', answer());
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
  });
});

describe('the pages without the tab around them', () => {
  test('a run page of a tab with no repository has no path, and the workflow tab waits for its run', async () => {
    kit = installKit(PROJECT, must(SCENARIOS.flow).results);
    const lone = new ActionsTabController({ id: 'nobody' });
    const loneData = actRepoData();
    loneData.page = { kind: 'run', runId: 900, attempt: null, tab: 'workflow' };
    const view = render(<>{renderActionsPage(lone, loneData)}</>);
    expect(shown.props?.repoPath).toBe('');
    expect(view.container.textContent).toBe('');
    loneData.page = { kind: 'runners' };
    view.rerender(<>{renderActionsPage(lone, loneData)}</>);
    await settle();
    expect(must(kept(loneData.extra, 'manage'), 'the Management controller').host.repoPath).toBe('');
  });

  test('a manage page that is not the page of the data starts on the caches', async () => {
    await openRun();
    expect(data().extra.has('manage')).toBe(false);
    ACTIONS_HOOKS.load?.(controller, { kind: 'deployments' }, { quiet: false });
    await settle();
    expect(data().extra.has('manage')).toBe(true);
    expect(kit.api.getActionsDeployments).toHaveBeenCalled();
  });

  test('the job of a link is found among the jobs read, then among the jobs of the runs', async () => {
    await openRun();
    const job = (id: number) => ({ id, runId: 900, name: `Job ${id}`, status: 'completed', conclusion: 'success', labels: [], steps: [] });
    const click = (id: string) => {
      const el = document.createElement('button');
      el.dataset.act = 'open-job';
      el.dataset.id = id;
      ACTIONS_HOOKS.click?.(controller, el, partly<React.MouseEvent>({}));
    };
    data().extra.set('job:7', { data: { job: job(7) } });
    data().extra.set('run:1@', { data: null });
    data().extra.set('run:900@', { data: answer({ jobs: [job(8)] }) });
    data().extra.set('run:901@', { data: { run: RUN } });
    data().extra.set('other', {});
    click('7');
    expect(data().page).toMatchObject({ kind: 'job', jobId: 7 });
    click('8');
    expect(data().page).toMatchObject({ kind: 'job', jobId: 8 });
    click('77');
    expect(data().page).toMatchObject({ kind: 'job', jobId: 77 });
    // A page with no run of its own takes the run of the job.
    act(() => {
      controller.go({ kind: 'run', runId: 0, attempt: null, tab: 'summary' });
    });
    click('8');
    expect(data().page).toMatchObject({ kind: 'job', runId: 900, jobId: 8 });
  });
});
