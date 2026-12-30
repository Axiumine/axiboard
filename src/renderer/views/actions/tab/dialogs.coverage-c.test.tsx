// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the Actions tab: the "…" of a run and of a workflow, and the menus that set one word of the search.
// Run: npx vitest run src/renderer/views/actions/tab/dialogs.coverage-c.test.tsx
import { callArg, callsOf, first, must } from '../../../../../testing/must';
import { nth } from '../../../../../testing/nth';
import { queryOf } from '../../../../../testing/test-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installKit, readyController, REPO_PATH, ciWorkflow } from '../../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../../testing/actions-coverage-kit';
import type { ActionsTabController } from './controller';
import { resetActionsTabState } from './controller';
import { actOpenFilterMenu, actRunMenu, actWorkflowMenu } from './dialogs';
import type { Run } from './types';
import { wireProjectPage } from '../../../app/wire/project-page';

wireProjectPage();

let kit: Kit;
const RUN: Run = { id: 900, number: 42, title: 'Fix', workflow: 'CI', event: 'push', status: 'completed', conclusion: 'failure', actor: 'ada', triggeringActor: 'bob', url: 'https://github.com/acme/widgets/actions/runs/900' };
const anchor = () => document.createElement('button');
const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
  });
const menu = () => nth(kit.menus, -1);
const pick = (label: string) => {
  const item = must(
    menu().find((i) => i.label === label),
    label,
  );
  act(() => {
    must(item.onClick, `the action of ${label}`)();
  });
};
const showDialog = (ctl: ActionsTabController) => render(<>{ctl.dialog?.node}</>);

beforeEach(() => {
  kit = installKit(
    { id: 'p', name: 'p', root: REPO_PATH, folders: [{ path: REPO_PATH }] },
    {
      editActions: { ok: true, message: 'Done it.' },
      getActionsRefs: { ok: true, branches: ['main', 'dev'], tags: [] },
    },
  );
});
afterEach(() => {
  cleanup();
  resetActionsTabState();
  kit.restore();
  vi.useRealTimers();
});

describe('the menu of a run', () => {
  test('does nothing without a repository', () => {
    const ctl = readyController();
    ctl.state.repositories = [];
    actRunMenu(ctl, anchor(), RUN);
    expect(kit.menus).toHaveLength(0);
  });

  test('a reader sees the file and the links, and each opens what it says', () => {
    const ctl = readyController({ canWrite: false });
    const button = anchor();
    actRunMenu(ctl, button, RUN);
    expect(menu().map((i) => (i.sep ? '---' : i.label))).toEqual(['View workflow file', '---', 'Open on GitHub here', 'Open in the browser']);
    pick('View workflow file');
    expect(ctl.repoData(REPO_PATH).page).toMatchObject({ kind: 'run', runId: 900, tab: 'workflow' });
    pick('Open on GitHub here');
    expect(kit.web.at(-1)).toEqual({ url: RUN.url, title: 'CI #42' });
    const open = vi.fn();
    window.api.openExternal = open;
    pick('Open in the browser');
    expect(open).toHaveBeenCalledWith(RUN.url);
    Reflect.deleteProperty(window.api, 'openExternal');
    pick('Open in the browser');
  });

  test('a writer may cancel a run that goes on', async () => {
    const ctl = readyController();
    actRunMenu(ctl, anchor(), { ...RUN, status: 'in_progress', conclusion: null });
    pick('Cancel run');
    showDialog(ctl);
    expect(screen.getByText('Cancel workflow run #42?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep running' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(callArg(kit.api.editActions, 0, 2)).toEqual({ kind: 'cancel', runId: 900 });
  });

  test('a writer may re-run all the jobs or the failed ones', () => {
    const ctl = readyController();
    actRunMenu(ctl, anchor(), RUN);
    pick('Re-run all jobs');
    showDialog(ctl);
    expect(screen.getByText('This re-runs every job of the run.')).toBeInTheDocument();
    cleanup();
    pick('Re-run failed jobs');
    showDialog(ctl);
    expect(screen.getByText('This re-runs the failed jobs and the jobs that depend on them.')).toBeInTheDocument();
  });

  test('a writer may approve a run from a fork', async () => {
    const ctl = readyController();
    actRunMenu(ctl, anchor(), { ...RUN, conclusion: 'action_required' });
    pick('Approve and run');
    showDialog(ctl);
    expect(screen.getByText(/comes from a fork/)).toBeInTheDocument();
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Approve and run' }), -1));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(callArg(kit.api.editActions, 0, 2)).toEqual({ kind: 'approve-fork', runId: 900 });
  });

  test('deleting the run that is on the page goes back, deleting another stays', async () => {
    const ctl = readyController();
    const data = ctl.repoData(REPO_PATH);
    data.page = { kind: 'run', runId: 900, attempt: null, tab: 'summary' };
    data.stack.push({ kind: 'runs', workflowId: null });
    actRunMenu(ctl, anchor(), RUN);
    pick('Delete workflow run');
    showDialog(ctl);
    expect(screen.getByText(/^CI #42:/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, permanently delete this workflow run' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(data.page.kind).toBe('runs');
    cleanup();
    data.page = { kind: 'run', runId: 5, attempt: null, tab: 'summary' };
    actRunMenu(ctl, anchor(), RUN);
    pick('Delete workflow run');
    showDialog(ctl);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, permanently delete this workflow run' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(data.page).toMatchObject({ kind: 'run', runId: 5 });
    cleanup();
    data.page = { kind: 'caches' };
    actRunMenu(ctl, anchor(), RUN);
    pick('Delete workflow run');
    showDialog(ctl);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, permanently delete this workflow run' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(data.page.kind).toBe('caches');
  });

  test('a repository whose permission is not known is treated as a reader', () => {
    const ctl = readyController();
    ctl.repoData(REPO_PATH).repo = null;
    actRunMenu(ctl, anchor(), RUN);
    expect(
      menu()
        .map((i) => i.label)
        .filter(Boolean),
    ).toEqual(['View workflow file', 'Open on GitHub here', 'Open in the browser']);
  });
});

describe('the menu of a workflow', () => {
  const labels = () => menu().map((i) => (i.sep ? '---' : i.label));

  test('does nothing for no workflow, or without a repository', () => {
    const ctl = readyController();
    actWorkflowMenu(ctl, anchor(), null);
    ctl.state.repositories = [];
    actWorkflowMenu(ctl, anchor(), ciWorkflow());
    expect(kit.menus).toHaveLength(0);
  });

  test('a writer sees the file, the badge, Disable for an active workflow and the page on GitHub', async () => {
    const ctl = readyController();
    actWorkflowMenu(ctl, anchor(), ciWorkflow());
    expect(labels()).toEqual(['View workflow file', 'Create status badge', '---', 'Disable workflow', '---', 'Open on GitHub here']);
    pick('View workflow file');
    expect(ctl.repoData(REPO_PATH).page).toEqual({ kind: 'file', path: '.github/workflows/ci.yml', ref: 'main' });
    pick('Create status badge');
    expect(ctl.dialog).not.toBeNull();
    ctl.closeDialog();
    pick('Open on GitHub here');
    expect(kit.web.at(-1)).toEqual({ url: 'https://github.com/acme/widgets/actions/workflows/ci.yml', title: 'CI' });
    pick('Disable workflow');
    showDialog(ctl);
    expect(screen.getByText(/stops running on its triggers/)).toBeInTheDocument();
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Disable workflow' }), -1));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(callArg(kit.api.editActions, 0, 2)).toEqual({ kind: 'disable', workflowId: 11 });
  });

  test('a disabled workflow offers Enable, which is done at once', async () => {
    const ctl = readyController();
    actWorkflowMenu(ctl, anchor(), ciWorkflow({ state: 'disabled_manually' }));
    expect(labels()).toContain('Enable workflow');
    pick('Enable workflow');
    await waitFor(() => expect(kit.api.editActions).toHaveBeenCalled());
    expect(callArg(kit.api.editActions, 0, 2)).toEqual({ kind: 'enable', workflowId: 11 });
  });

  test('a reader cannot change it, and a workflow run by GitHub has no file and no changes', () => {
    const reader = readyController({ canWrite: false });
    actWorkflowMenu(reader, anchor(), ciWorkflow());
    expect(labels()).toEqual(['View workflow file', 'Create status badge', '---', 'Open on GitHub here']);
    const ctl = readyController();
    actWorkflowMenu(ctl, anchor(), ciWorkflow({ dynamic: true }));
    expect(labels()).toEqual(['Create status badge', '---', 'Open on GitHub here']);
  });

  test('the page on GitHub is the one of the workflow when the repository is not known', () => {
    const ctl = readyController();
    ctl.repoData(REPO_PATH).repo = null;
    actWorkflowMenu(ctl, anchor(), ciWorkflow());
    pick('Open on GitHub here');
    expect(kit.web.at(-1)).toEqual({ url: 'https://github.com/acme/widgets/blob/main/.github/workflows/ci.yml', title: 'CI' });
    cleanup();
    ctl.repoData(REPO_PATH).repo = null;
    const noUrl = readyController();
    noUrl.repoData(REPO_PATH).repo = null;
    const bare = ciWorkflow();
    delete bare.url;
    actWorkflowMenu(noUrl, anchor(), bare);
    pick('Open on GitHub here');
    expect(kit.web).toHaveLength(1);
  });

  test('a repository with no default branch opens the file at HEAD', () => {
    const ctl = readyController();
    const data = ctl.repoData(REPO_PATH);
    if (data.repo) delete data.repo.defaultBranch;
    actWorkflowMenu(ctl, anchor(), ciWorkflow());
    pick('View workflow file');
    expect(data.page).toMatchObject({ kind: 'file', ref: 'HEAD' });
  });
});

describe('the filter menus', () => {
  const open = async (ctl: ActionsTabController, key: string) => {
    await act(async () => {
      await actOpenFilterMenu(ctl, anchor(), key);
    });
    return nth(kit.filterMenus, -1);
  };
  const options = (m: HTMLElement) => Array.from(m.querySelectorAll('.act-menu-option')).map((o) => o.getAttribute('data-value'));

  test('does nothing without a repository, or when the menu cannot be drawn', async () => {
    const ctl = readyController();
    ctl.state.repositories = [];
    await actOpenFilterMenu(ctl, anchor(), 'event');
    expect(kit.filterMenus).toHaveLength(0);
    const again = readyController();
    const { pageDeps } = await import('../page-deps');
    const draw = pageDeps.prOpenCheckMenu;
    pageDeps.prOpenCheckMenu = () => null;
    await actOpenFilterMenu(again, anchor(), 'branch');
    pageDeps.prOpenCheckMenu = draw;
    expect(kit.api.getActionsRefs).not.toHaveBeenCalled();
  });

  test('the workflow menu lists the workflows by name, and choosing one sets the word and reads again', async () => {
    const ctl = readyController({ workflows: [ciWorkflow(), ciWorkflow({ id: 12, name: 'Deploy' })] });
    const data = ctl.repoData(REPO_PATH);
    const m = await open(ctl, 'workflow');
    expect(within(m).getByText('Filter by workflow')).toBeInTheDocument();
    expect(options(m)).toEqual(['CI', 'Deploy']);
    expect(m.querySelector('.pr-filter-reset')).toBeNull();
    fireEvent.click(first(m, '[data-value="Deploy"]'));
    expect(data.query).toBe('workflow:Deploy');
    expect(data.pageNo).toBe(1);
    expect(kit.filterMenus).toHaveLength(0);
    await settle();
  });

  test('the event and status menus list their choices, the one in use is marked and can be cleared', async () => {
    const ctl = readyController();
    const data = ctl.repoData(REPO_PATH);
    data.query = 'event:push';
    const m = await open(ctl, 'event');
    expect(options(m)).toContain('push');
    expect(m.querySelector('.act-menu-option.is-on')?.getAttribute('data-value')).toBe('push');
    fireEvent.click(first(m, '[data-act="clear"]'));
    expect(data.query).toBe('');
    await settle();
    cleanup();
    const status = await open(ctl, 'is');
    expect(within(status).getByText('Filter by status')).toBeInTheDocument();
    expect(options(status).length).toBeGreaterThan(2);
  });

  test('the actor menu lists the people seen in the runs, and a typed name can be chosen with Enter', async () => {
    const ctl = readyController();
    const data = ctl.repoData(REPO_PATH);
    const bareRun = { ...RUN, id: 2 };
    delete bareRun.actor;
    delete bareRun.triggeringActor;
    data.runs.set('||1', { data: { total: 3, runs: [RUN, bareRun, { ...RUN, id: 3, actor: 'ada', triggeringActor: 'cy' }] }, error: null, errorCode: null, loading: false, loadedAt: 1, request: 0 });
    data.runs.set('||2', { data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0 });
    const m = await open(ctl, 'actor');
    expect(options(m)).toEqual(['ada', 'bob', 'cy']);
    const box = queryOf(m, '.act-menu-filter', HTMLInputElement);
    fireEvent.input(box, { target: { value: 'zed' } });
    expect(options(m)).toEqual(['zed']);
    fireEvent.input(box, { target: { value: 'a' } });
    expect(options(m)).toEqual(['a', 'ada']);
    fireEvent.input(box, { target: { value: 'nobody-here' } });
    fireEvent.input(box, { target: { value: '' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(data.query).toBe('');
    fireEvent.input(box, { target: { value: 'zed' } });
    fireEvent.keyDown(box, { key: 'a' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(data.query).toBe('actor:zed');
    await settle();
  });

  test('a menu with nothing to show says so, and Enter chooses nothing in a list of fixed choices', async () => {
    const ctl = readyController({ workflows: [] });
    const data = ctl.repoData(REPO_PATH);
    const m = await open(ctl, 'workflow');
    expect(m.querySelector('.pr-filter-empty')?.textContent).toBe('Nothing matches');
    const box = queryOf(m, '.act-menu-filter', HTMLInputElement);
    fireEvent.input(box, { target: { value: 'x' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(data.query).toBe('');
    // The workflows of the repository are not read yet: no list at all.
    data.workflows.data = null;
    cleanup();
    expect(options(await open(ctl, 'workflow'))).toEqual([]);
    cleanup();
    expect(options(await open(ctl, 'other'))).toEqual([]);
  });

  test('the branch menu lists the branches of the repository, and typing looks for more after a pause', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ctl = readyController();
    const data = ctl.repoData(REPO_PATH);
    data.remote = 'upstream';
    const m = await open(ctl, 'branch');
    expect(options(m)).toEqual(['main', 'dev']);
    expect(kit.api.getActionsRefs).toHaveBeenCalledWith(ctl.project.id, REPO_PATH, { remote: 'upstream', query: null });
    const box = queryOf(m, '.act-menu-filter', HTMLInputElement);
    kit.api.getActionsRefs.mockResolvedValue({ ok: true, branches: ['feature/x'], tags: [] });
    fireEvent.input(box, { target: { value: 'fea' } });
    fireEvent.input(box, { target: { value: 'feat' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(options(m)).toEqual(['feat', 'feature/x']);
    expect(callsOf(kit.api.getActionsRefs).at(-1)?.[2]).toEqual({ remote: 'upstream', query: 'feat' });
    fireEvent.input(box, { target: { value: '' } });
    kit.api.getActionsRefs.mockResolvedValue({ ok: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(options(m)).toEqual([]);
    fireEvent.input(box, { target: { value: 'dev' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(data.query).toBe('branch:dev');
  });

  test('branches that could not be read, or that came after the menu closed, change nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: false });
    const ctl = readyController();
    const m = await open(ctl, 'branch');
    expect(options(m)).toEqual([]);
    const box = queryOf(m, '.act-menu-filter', HTMLInputElement);
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: true, branches: ['late'] });
    fireEvent.input(box, { target: { value: 'l' } });
    m.remove();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: false });
    const second = await open(ctl, 'branch');
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: false });
    fireEvent.input(queryOf(second, '.act-menu-filter', HTMLInputElement), { target: { value: 'z' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(options(second)).toEqual([]);
  });

  test('an answer with no branches draws none, and a menu that has no search box takes none', async () => {
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: true });
    const ctl = readyController();
    expect(options(await open(ctl, 'branch'))).toEqual([]);
    cleanup();
    const { pageDeps } = await import('../page-deps');
    const draw = pageDeps.prOpenCheckMenu;
    pageDeps.prOpenCheckMenu = (_button, id) => {
      const bare = document.createElement('div');
      bare.id = id;
      document.body.appendChild(bare);
      kit.filterMenus.push(bare);
      return bare;
    };
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: true, branches: ['main'] });
    await act(async () => {
      await actOpenFilterMenu(ctl, anchor(), 'branch');
    });
    pageDeps.prOpenCheckMenu = draw;
    expect(kit.api.getActionsRefs).toHaveBeenCalledTimes(2);
  });

  test('branches that arrive after the menu was closed are not drawn', async () => {
    let release: (value: unknown) => void = () => {};
    kit.api.getActionsRefs.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const ctl = readyController();
    const pending = act(async () => {
      await actOpenFilterMenu(ctl, anchor(), 'branch');
    });
    await settle();
    nth(kit.filterMenus, -1).remove();
    release({ ok: true, branches: ['gone'] });
    await pending;
    expect(document.querySelector('[data-value="gone"]')).toBeNull();
  });
});
