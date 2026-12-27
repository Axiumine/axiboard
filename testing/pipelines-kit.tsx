// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the component tests of the GitLab Pipelines view share: a faked window.api with the view's channels, the
// fixtures of a pipeline, a job, a stage and their details, a real store for the project folder, and a render that
// follows the store.
import { act, render } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { PipelinesStore, resetStores, storeFor } from '../src/renderer/views/gitlab/pipelines/store';
import type { Entry } from '../src/renderer/views/gitlab/pipelines/store';
import type { Job, JobDetail, Person, Pipeline, PipelineDetail, PipelineList, Stage } from '../src/renderer/views/gitlab/pipelines/types';
import { unchecked } from './stand-in';

export const PATH = '/code/widgets';
export const BASE = 'https://gitlab.com/acme/widgets';

type Fn = Mock<(...args: unknown[]) => Promise<unknown>>;

export const METHODS = ['getGitlabPipelines', 'getGitlabPipeline', 'getGitlabJob', 'getGitlabJobLog', 'getGitlabCiFile', 'getGitlabRunForm', 'getGitlabPipelinesManage', 'editGitlabPipelines', 'saveGitlabJobLog', 'saveGitlabJobArtifacts', 'openExternal'] as const;

export type Api = Record<(typeof METHODS)[number], Fn>;

export const ann: Person = { username: 'ann', name: 'Ann Lee', avatarUrl: null, webUrl: 'https://gitlab.com/ann' };

export const pipeline = (id: number, extra: Partial<Pipeline> = {}): Pipeline => ({
  id,
  iid: id - 1000,
  projectId: 7,
  sha: `${id}`.repeat(10).slice(0, 40),
  ref: 'main',
  tag: false,
  status: 'success',
  source: 'push',
  name: null,
  createdAt: '2026-12-18T20:12:09Z',
  updatedAt: '2026-12-18T20:21:45Z',
  startedAt: '2026-12-18T20:12:10Z',
  finishedAt: '2026-12-18T20:21:45Z',
  duration: 572,
  queuedDuration: 1,
  coverage: null,
  user: ann,
  mrIid: null,
  webUrl: `${BASE}/-/pipelines/${id}`,
  yamlErrors: null,
  ...extra,
});

export const job = (id: number, extra: Partial<Job> = {}): Job => ({
  id,
  name: `job-${id}`,
  stage: 'test',
  status: 'success',
  allowFailure: false,
  createdAt: '2026-12-18T20:12:09Z',
  startedAt: '2026-12-18T20:12:10Z',
  finishedAt: '2026-12-18T20:12:58Z',
  duration: 48,
  queuedDuration: 0.5,
  coverage: null,
  webUrl: `${BASE}/-/jobs/${id}`,
  failureReason: null,
  tags: [],
  runner: null,
  user: ann,
  artifacts: [],
  hasArchive: false,
  artifactsExpireAt: null,
  erasedAt: null,
  pipelineId: 2001,
  ref: 'main',
  downstream: null,
  ...extra,
});

export const stage = (name: string, jobs: Job[], status = 'success'): Stage => ({ name, status, jobs });

export const detailOf = (id: number, extra: Partial<PipelineDetail> = {}, row: Partial<Pipeline> = {}): PipelineDetail => ({
  pipeline: pipeline(id, row),
  stages: [stage('build', [job(1, { stage: 'build', name: 'compile' })])],
  summary: null,
  variables: null,
  ...extra,
});

export const jobDetail = (id: number, extra: Partial<Job> = {}): JobDetail => ({
  job: job(id, extra),
  commit: null,
  pipeline: { id: 2001, ref: 'main', sha: 'a'.repeat(40), status: 'success' },
});

export const listOf = (items: Pipeline[], extra: Partial<PipelineList> = {}): PipelineList => ({ items, page: 1, nextPage: null, ...extra });

const ok = (data: object): Promise<unknown> => Promise.resolve({ ok: true, ...data });

/** A fake window.api whose channels answer with an empty but valid answer; tests change them with mockResolvedValue. */
export function setUpApi(): Api {
  const api = unchecked<Api>(Object.fromEntries(METHODS.map((name) => [name, vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve({ ok: true }))])));
  api.getGitlabPipelines.mockImplementation(() => ok(listOf([])));
  api.getGitlabPipeline.mockImplementation((_id, _folder, opts) => ok(detailOf(unchecked<{ pipelineId: number }>(opts).pipelineId)));
  api.getGitlabJob.mockImplementation((_id, _folder, opts) => ok(jobDetail(unchecked<{ jobId: number }>(opts).jobId)));
  api.getGitlabJobLog.mockImplementation(() => ok({ text: 'hello\n', truncated: false }));
  api.getGitlabRunForm.mockImplementation(() => ok({ defaultBranch: 'main', branches: ['main', 'dev'], tags: ['v1'], ref: 'main', variables: [] }));
  api.editGitlabPipelines.mockImplementation(() => ok({ kind: 'x', message: 'Done.' }));
  Object.assign(window, { api: api });
  return api;
}

export function tearDownApi(): void {
  resetStores();
  Reflect.deleteProperty(window, 'api');
}

/** A store for the project's folder on origin, fresh. */
export function makeStore(): PipelinesStore {
  resetStores();
  return storeFor('p1', PATH, 'origin');
}

function Live({ store, view }: Readonly<{ store: PipelinesStore; view: () => ReactElement }>): ReactElement {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return view();
}

/** Renders `view`, and draws it again whenever the store bumps. */
export const renderLive = (store: PipelinesStore, view: () => ReactElement): RenderResult => render(<Live store={store} view={view} />);

/** Let the reads the store started finish, and the tree follow. */
export const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** The element a selector finds, or a failure that says which selector found none. */
export function pick(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
}

/** Put what an entry of the store holds, and let the view follow. */
export function put<T>(store: PipelinesStore, map: Map<number, Entry<T>>, id: number, data: T): void {
  act(() => {
    store.slot(map, id).data = data;
    store.bump();
  });
}

/** The item at `index` of a list, or a failure that says the list is too short. */
export function nth<T>(list: readonly T[], index: number): T {
  const item = list.at(index);
  if (item === undefined) throw new Error(`The list has no item ${index}`);
  return item;
}
