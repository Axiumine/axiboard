// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the coverage tests of the run and job pages (RunView) share: canned answers for a run and a job, a host that
// records what the page asks of the tab, and a way to press a page action by its name.
import { act, render } from '@testing-library/react';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { RunView } from '../src/renderer/views/actions/run/RunView';
import { must, reactHandler, callable } from './must';
import type { ActionsApi } from './actions-api-names';
import type { JobAnswer, JobInfo, MenuItem, RunAnswer, RunHost, RunInfo, RunPageRef, RunViewProps, StepInfo } from '../src/renderer/views/actions/run/types';
import { partly, unchecked } from './stand-in';

export const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
export const REPO = { host: 'github.com', owner: 'acme', repo: 'widgets' };
export const REPO_PATH = '/home/user/demo-shop';

export const runInfo = (extra: Partial<RunInfo> = {}): RunInfo => ({
  id: 900,
  number: 42,
  title: 'Fix the cart',
  workflow: 'CI',
  path: '.github/workflows/ci.yml',
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  branch: 'main',
  sha: SHA,
  actor: 'ada',
  triggeringActor: 'ada',
  pullRequests: [],
  attempt: 1,
  createdAt: '2026-01-01T15:00:00Z',
  startedAt: '2026-01-01T15:00:05Z',
  updatedAt: '2026-01-01T15:10:00Z',
  url: 'https://github.com/acme/widgets/actions/runs/900',
  ...extra,
});

export const stepInfo = (number: number, extra: Partial<StepInfo> = {}): StepInfo => ({
  number,
  name: `Step ${number}`,
  status: 'completed',
  conclusion: 'success',
  startedAt: '2026-01-01T15:01:00Z',
  completedAt: '2026-01-01T15:02:00Z',
  ...extra,
});

export const jobInfo = (id: number, extra: Partial<JobInfo> = {}): JobInfo => ({
  id,
  runId: 900,
  name: `Job ${id}`,
  status: 'completed',
  conclusion: 'success',
  createdAt: '2026-01-01T15:00:00Z',
  startedAt: '2026-01-01T15:00:10Z',
  completedAt: '2026-01-01T15:05:00Z',
  url: `https://github.com/acme/widgets/actions/runs/900/job/${id}`,
  sha: SHA,
  labels: ['ubuntu-latest'],
  runnerName: 'runner-1',
  runnerGroup: 'GitHub Actions',
  steps: [stepInfo(1), stepInfo(2, { conclusion: 'failure' }), stepInfo(3, { status: 'in_progress', conclusion: null })],
  ...extra,
});

export const runAnswer = (extra: Partial<RunAnswer> = {}): RunAnswer => ({
  ok: true,
  run: runInfo(),
  jobs: [jobInfo(1), jobInfo(2)],
  attempt: 1,
  attempts: 1,
  workflow: { jobs: [{ key: 'a', name: 'A' }] },
  annotations: {},
  artifacts: [],
  pendingDeployments: [],
  approvals: [],
  concurrency: [],
  ...extra,
});

export const jobAnswer = (job: JobInfo = jobInfo(7), extra: Partial<JobAnswer> = {}): JobAnswer => ({ ok: true, job, annotations: [], ...extra });

/** A host that records every call; a test can take methods away to see the page without them. */
export function makeHost(): { [K in keyof RunHost]-?: Mock<NonNullable<RunHost[K]>> } {
  return {
    go: vi.fn<RunHost['go']>(),
    back: vi.fn<RunHost['back']>(),
    notice: vi.fn<RunHost['notice']>(),
    openWeb: vi.fn<RunHost['openWeb']>(),
    menu: vi.fn<RunHost['menu']>(),
    rate: vi.fn<NonNullable<RunHost['rate']>>(),
    refreshSoon: vi.fn<NonNullable<RunHost['refreshSoon']>>(),
    rerunDialog: vi.fn<NonNullable<RunHost['rerunDialog']>>(),
    retry: vi.fn<NonNullable<RunHost['retry']>>(),
    changed: vi.fn<NonNullable<RunHost['changed']>>(),
    loaded: vi.fn<NonNullable<RunHost['loaded']>>(),
    dialog: vi.fn<NonNullable<RunHost['dialog']>>(),
  };
}

export type Api = ActionsApi;

/** window.api made of canned answers: a value, or a function of the call's arguments, per method. */
export function installApi(results: Record<string, unknown>): Api {
  const api: Record<string, Mock> = {};
  for (const [name, value] of Object.entries(results)) {
    api[name] = vi.fn(typeof value === 'function' ? callable(value) : () => Promise.resolve(value));
  }
  Object.assign(window, { api: api });
  return partly<Api>(api);
}

export const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
  });

export interface Mounted {
  host: ReturnType<typeof makeHost>;
  props: RunViewProps;
  rerender(next?: Partial<RunViewProps>): void;
  /** Presses the page action `name` as if a button with these data attributes was clicked. */
  press(name: string, dataset?: Record<string, string>): Promise<void>;
  unmount(): void;
}

const RUN_PAGE: RunPageRef = { kind: 'run', runId: 900, attempt: null, tab: 'summary' };

/** RunView on a page, with a recording host; waits for the first reading. */
export async function mountRunView(props: Partial<RunViewProps> = {}, host = makeHost()): Promise<Mounted> {
  const all: RunViewProps = { projectId: 'p1', repoPath: REPO_PATH, remote: null, canWrite: true, repo: REPO, page: RUN_PAGE, host, ...props };
  const view = render(<RunView {...all} />);
  await settle();
  return {
    host,
    props: all,
    rerender: (next = {}) => {
      Object.assign(all, next);
      view.rerender(<RunView {...all} />);
    },
    press: async (name, dataset = {}) => {
      const source = view.container.querySelector('[data-act="back"]') ?? view.container.querySelector('[data-act]');
      const onClick = reactHandler(must(source), 'onClick');
      const el = document.createElement('button');
      el.dataset.act = name;
      Object.assign(el.dataset, dataset);
      await act(async () => {
        onClick({ currentTarget: el, target: el });
        await Promise.resolve();
      });
      await settle();
    },
    unmount: () => view.unmount(),
  };
}

/** The items of the last menu the page opened. */
export const lastMenu = (host: ReturnType<typeof makeHost>): MenuItem[] => unchecked<MenuItem[]>(host.menu.mock.calls.at(-1)?.[0]);

/** Item `index` of the last menu the page opened. */
export const menuItem = (host: ReturnType<typeof makeHost>, index: number): MenuItem => must(lastMenu(host)[index], `menu item ${index}`);
