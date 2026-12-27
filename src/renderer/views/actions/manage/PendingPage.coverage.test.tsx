// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pending jobs page: its states, the table with the columns the user keeps, the link buttons and what the controller reads.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../../../testing/need-value';
import { partly } from '../../../../../testing/stand-in';
import type { WindowApi } from '../../../../common/ipc/types';
import { ManageController } from './controller';
import { ManageView } from './ManageView';
import { COLUMNS_STORAGE_KEY, DEFAULT_COLUMNS } from './pending-model';
import type { ManageHost, Notice, PendingAnswer, PendingJob } from './types';

function makeHost() {
  const log: string[] = [];
  const notices: (Notice | null)[] = [];
  const host: ManageHost = {
    projectId: 'p1',
    repoPath: '/repo',
    remote: () => 'origin',
    canWrite: () => true,
    setNotice: (notice) => {
      notices.push(notice);
    },
    setRate: () => {},
    loaded: () => {
      log.push('loaded');
    },
    setDialogOpen: () => {},
    refreshSoon: () => {},
    openRun: (page) => {
      log.push(`run ${JSON.stringify(page)}`);
    },
    retry: () => {
      log.push('retry');
    },
    openGitHubPage: () => {},
    openLink: (kind, target) => {
      log.push(`${kind} ${JSON.stringify(target)}`);
    },
  };
  return { host, log, notices };
}

const NOW = Date.parse('2026-01-01T12:00:00Z');
const job = (key: string, patch: Partial<PendingJob> = {}): PendingJob => ({
  key,
  runId: 7,
  attempt: 1,
  jobId: 70,
  workflow: 'CI',
  title: 'Fix the widget',
  job: 'build',
  branch: 'main',
  event: 'push',
  actor: 'dev-one',
  labels: ['self-hosted', 'gpu'],
  state: 'queued',
  reason: 'runners_busy',
  url: 'https://github.com/acme/widgets/actions/runs/7/job/70',
  since: '2026-01-01T11:55:00Z',
  ...patch,
});
const answer = (jobs: PendingJob[], patch: Partial<PendingAnswer> = {}): PendingAnswer => ({
  ok: true,
  owner: 'acme',
  repo: 'widgets',
  jobs,
  runs: jobs.length,
  truncated: false,
  runnersComplete: true,
  ...patch,
});

let calls: unknown[][];
let reply: () => unknown;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  calls = [];
  reply = () => answer([]);
  window.api = partly<WindowApi>({
    getActionsPending: (...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(reply());
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  Reflect.deleteProperty(window, 'api');
});

async function open(next: () => unknown) {
  reply = next;
  const fixture = makeHost();
  const controller = new ManageController(fixture.host, 'pending');
  render(<ManageView controller={controller} />);
  await act(async () => {
    await controller.loadPending();
  });
  return { ...fixture, controller };
}

const LABELS: Partial<Record<string, string>> = { reason: 'Why', workflow: 'Workflow', job: 'Job', branch: 'Branch', event: 'Event', actor: 'By', labels: 'Needs labels', link: 'Link' };
/** The queries of the n-th row of the table (the head is row 0). */
const inRow = (n: number) => within(need(screen.getAllByRole('row')[n], `row ${n}`));
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent);

describe('the states', () => {
  test('before anything is read only the head shows; while it is read, a line says so', () => {
    reply = () => new Promise(() => {});
    const fixture = makeHost();
    const controller = new ManageController(fixture.host, 'pending');
    const { container } = render(<ManageView controller={controller} />);
    expect(screen.getByRole('heading', { name: 'Pending jobs' })).toBeInTheDocument();
    expect(screen.getByText('Jobs waiting to start, and why')).toBeInTheDocument();
    expect(container.querySelector('.act-table, .git-loading, .act-empty')).toBeNull();
    act(() => {
      void controller.loadPending();
    });
    expect(screen.getByText('Reading the waiting jobs…')).toBeInTheDocument();
  });

  test('an error says what failed and Try again asks the tab', async () => {
    const { log } = await open(() => ({ error: 'gh is not signed in', code: 'gh-auth' }));
    expect(screen.getByText('Sign in to GitHub')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(log).toContain('retry');
  });

  test('a repository where nothing waits says so', async () => {
    await open(() => answer([]));
    expect(screen.getByText('No job is waiting.')).toBeInTheDocument();
    expect(screen.getByText('0 jobs waiting')).toBeInTheDocument();
  });

  test('the call carries the project, the repository and the remote', async () => {
    await open(() => answer([]));
    expect(calls).toEqual([['p1', '/repo', { remote: 'origin' }]]);
  });

  test('a read that fails after one that worked keeps the table and tells the tab', async () => {
    const { controller, notices } = await open(() => answer([job('a')]));
    reply = () => ({ error: 'GitHub needs a pause', code: 'rate-limited' });
    await act(async () => {
      await controller.loadPending({ quiet: true });
    });
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(notices).toEqual([{ kind: 'error', text: 'GitHub needs a pause' }]);
  });
});

describe('the table', () => {
  test('each waiting job is a row with its time, reason and labels; the head counts the ones that will not start', async () => {
    await open(() => answer([job('a'), job('b', { reason: 'no_runner', job: '', jobId: null, labels: [], since: '2026-01-01T09:30:00Z' }), job('c', { reason: 'runners_offline', since: '2025-12-30T09:00:00Z' }), job('d', { reason: 'brand_new', since: '2026-01-01T11:59:50Z' })]));
    expect(headers()).toEqual(['Waiting', 'Why', 'Workflow', 'Job', 'Branch', 'Event', 'By', 'Needs labels', 'Link']);
    expect(screen.getByText('4 jobs waiting, 2 will not start by themselves')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(5);
    const first = inRow(1);
    expect(first.getByText('5m')).toBeInTheDocument();
    expect(first.getByText('● Runners busy')).toHaveAttribute('title', 'Runners with its labels are online, all occupied.');
    expect(first.getByText('gpu')).toHaveClass('act-label');
    expect(inRow(2).getByText('(whole run)')).toBeInTheDocument();
    expect(inRow(2).getByText('2h 30m')).toBeInTheDocument();
    expect(inRow(3).getByText('2d 3h')).toBeInTheDocument();
    expect(inRow(4).getByText('● brand_new')).toBeInTheDocument();
    expect(inRow(4).getByText('10s')).toBeInTheDocument();
  });

  test('one job reads "1 job waiting"', async () => {
    await open(() => answer([job('a')]));
    expect(screen.getByText('1 job waiting')).toBeInTheDocument();
  });

  test("Open goes to the job's page, or to the run's when the run has no job; the globe opens the browser", async () => {
    const { log } = await open(() => answer([job('a'), job('b', { jobId: null, runId: 9, url: 'https://github.com/acme/widgets/actions/runs/9' })]));
    const opens = screen.getAllByRole('button', { name: 'Open' });
    fireEvent.click(need(opens[0], 'Open button'));
    fireEvent.click(need(opens[1], 'second Open button'));
    fireEvent.click(need(screen.getAllByRole('button', { name: 'Open on GitHub in the browser' })[0], 'globe button'));
    expect(log.filter((l) => !l.startsWith('loaded'))).toEqual(['run {"kind":"job","runId":7,"jobId":70,"attempt":null}', 'run {"kind":"run","runId":9,"attempt":null,"tab":"summary"}', 'link-browser {"url":"https://github.com/acme/widgets/actions/runs/7/job/70"}']);
  });

  test('the notes say when only the newest runs were looked at and when some runners could not be read', async () => {
    await open(() => answer([job('a')], { truncated: true, runs: 40, runnersComplete: false }));
    expect(screen.getByText('Only the newest 40 unfinished runs are looked at.')).toBeInTheDocument();
    expect(screen.getByText(/Some runners could not be read/)).toBeInTheDocument();
    cleanup();
    await open(() => answer([job('a')], { truncated: true, runs: 1 }));
    expect(screen.getByText('Only the newest 1 unfinished run are looked at.')).toBeInTheDocument();
    expect(screen.queryByText(/Some runners could not be read/)).toBeNull();
  });

  test('without notes there is no banner', async () => {
    await open(() => answer([job('a')]));
    expect(document.querySelector('.act-banner')).toBeNull();
  });
});

describe('the columns', () => {
  const openPicker = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  test('the picker lists every column, checked when shown, and a choice takes effect and is kept', async () => {
    await open(() => answer([job('a')]));
    await openPicker();
    const boxes = screen.getAllByRole<HTMLInputElement>('checkbox');
    expect(boxes).toHaveLength(13);
    expect(boxes.filter((b) => b.checked)).toHaveLength(DEFAULT_COLUMNS.length);
    fireEvent.click(screen.getByLabelText('Repository'));
    fireEvent.click(screen.getByLabelText('Owner'));
    fireEvent.click(screen.getByLabelText('Job'));
    expect(headers()).toEqual(['Waiting', 'Why', 'Workflow', 'Branch', 'Event', 'By', 'Needs labels', 'Repository', 'Owner', 'Link']);
    const row = inRow(1);
    expect(row.getByText('widgets')).toBeInTheDocument();
    expect(row.getByText('acme')).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(COLUMNS_STORAGE_KEY) || '[]')).toEqual(['waiting', 'reason', 'workflow', 'branch', 'event', 'actor', 'labels', 'repository', 'owner', 'link']);
  });

  test("the table's grid has a track for each column shown", async () => {
    await open(() => answer([job('a')]));
    const table = screen.getByRole('table');
    expect(table.style.getPropertyValue('--act-pending-grid').split(' minmax').length).toBeGreaterThan(5);
  });

  test('the columns that start hidden show their text when asked for', async () => {
    await open(() => answer([job('a')]));
    await openPicker();
    fireEvent.click(screen.getByLabelText('State'));
    fireEvent.click(screen.getByLabelText('Title'));
    const row = inRow(1);
    expect(row.getByText('queued')).toBeInTheDocument();
    expect(row.getByText('Fix the widget')).toHaveAttribute('title', 'Fix the widget');
  });

  test('the last column shown cannot be hidden, and Reset brings the first ones back', async () => {
    await open(() => answer([job('a')]));
    await openPicker();
    for (const key of DEFAULT_COLUMNS.filter((k) => k !== 'waiting')) {
      const label = LABELS[key];
      fireEvent.click(screen.getByLabelText(label ?? key));
    }
    expect(headers()).toEqual(['Waiting']);
    expect(screen.getByLabelText('Waiting')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(headers()).toHaveLength(DEFAULT_COLUMNS.length);
    expect(screen.getByLabelText('Waiting')).not.toBeDisabled();
  });

  test('the choice of an earlier visit is used when the page opens', async () => {
    window.localStorage.setItem(COLUMNS_STORAGE_KEY, '["job","waiting"]');
    await open(() => answer([job('a')]));
    expect(headers()).toEqual(['Waiting', 'Job']);
  });

  test('the picker closes with its button, with Escape, and with a press outside it', async () => {
    await open(() => answer([job('a')]));
    await openPicker();
    expect(screen.getByText('Reset')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
    expect(screen.queryByText('Reset')).toBeNull();
    await openPicker();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Reset')).toBeNull();
    await openPicker();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Reset')).toBeNull();
  });
});

describe('what the controller does', () => {
  test('going to the page reads it', async () => {
    reply = () => answer([job('a')]);
    const { host } = makeHost();
    const controller = new ManageController(host, 'caches');
    act(() => {
      controller.go('pending');
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(calls).toHaveLength(1);
    expect(controller.getSnapshot().pending.entry.data?.jobs).toHaveLength(1);
  });
});
