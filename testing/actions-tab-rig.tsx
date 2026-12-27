// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab drawn whole on a canned window.api, for its tests: open() and what they read of it.
import * as React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { first, must } from './must';
import { installKit, REPO_PATH, ciWorkflow } from './actions-coverage-kit';
import type { Kit } from './actions-coverage-kit';
import { pageDeps } from '../src/renderer/views/actions/page-deps';
import { ActionsTab } from '../src/renderer/views/actions/tab/ActionsTab';
import type { ActionsTabProps } from '../src/renderer/views/actions/tab/ActionsTab';
import type { ActionsTabController } from '../src/renderer/views/actions/tab/controller';
import { resetActionsTabState } from '../src/renderer/views/actions/tab/controller';
import type { Repository, Run } from '../src/renderer/views/actions/tab/types';

export const RUN: Run = {
  id: 1,
  number: 7,
  title: 'Fix the cart',
  workflow: 'CI',
  event: 'push',
  status: 'completed',
  conclusion: 'failure',
  branch: 'main',
  sha: 'abcdef1234567890abcdef1234567890abcdef12',
  actor: 'ada',
  createdAt: '2026-01-10T11:00:00Z',
  updatedAt: '2026-01-10T11:05:00Z',
  url: 'https://github.com/acme/widgets/actions/runs/1',
};
export const REPO_INFO = { nameWithOwner: 'acme/widgets', host: 'github.com', owner: 'acme', repo: 'widgets', canWrite: true, isAdmin: false, defaultBranch: 'main' };
export const WORKFLOWS = [ciWorkflow(), ciWorkflow({ id: 12, name: 'Deploy', path: '.github/workflows/deploy.yml', file: 'deploy.yml', state: 'disabled_manually' }), ciWorkflow({ id: 13, name: 'Dyn', dynamic: true })];
export const project = { id: 'tab-p', name: 'tab', root: REPO_PATH, folders: [{ path: REPO_PATH }] };

export let kit: Kit;
export let controller: ActionsTabController;

/** A canned window.api on the project, the one a test restores when it ends. */
export function install(results: Record<string, unknown>): void {
  kit = installKit(project, results);
}
export const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
  });
export const q = (selector: string): HTMLElement => first(document, selector);
export const qa = (selector: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(selector));
export const click = async (selector: string) => {
  fireEvent.click(q(selector));
  await settle();
};
export const here = () => must(controller.current(), 'the repository');

export const base = (): Record<string, unknown> => ({
  getActionsWorkflows: { ok: true, workflows: WORKFLOWS, lockfile: true, repo: { ...REPO_INFO }, remotes: [] },
  getActionsRuns: { ok: true, total: 60, runs: [RUN, { ...RUN, id: 2, title: 'Other' }] },
  getActionsDispatchForm: { ok: true, available: true, ref: 'main', events: [], fields: [] },
  getActionsWorkflowFile: { ok: true, text: 'name: CI' },
  getActionsRefs: { ok: true, branches: ['main'], tags: [] },
  editActions: { ok: true, message: 'Done.' },
});

export async function open(results: Record<string, unknown> = base(), props: Partial<ActionsTabProps> = {}, repos?: Repository[]) {
  install(results);
  if (repos)
    pageDeps.prLoadRepositories = (_p, state) => {
      state.repositories = repos;
      return Promise.resolve();
    };
  const ref = React.createRef<ActionsTabController>();
  const view = render(<ActionsTab project={project} controllerRef={ref} {...props} />);
  await settle();
  controller = must(ref.current, 'the controller');
  return view;
}

/** A fresh tab state for each test, and nothing of it left behind. */
export function tabLifecycle(): void {
  beforeEach(() => {
    resetActionsTabState();
  });
  afterEach(() => {
    cleanup();
    resetActionsTabState();
    kit.restore();
    vi.useRealTimers();
  });
}
