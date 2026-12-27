// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Queue tab asks of the main process (src/common/ipc/merge-queue-api.d.ts). Every argument comes from a page
// and is checked here; a wrong one, or a failure, is answered with `{ error }`.

import type { MergeQueueAction, MergeQueueRequest, QueueLanding } from '../../common/ipc/merge-queue-api';
import { fieldsOf, isList, messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import type { Dashboards } from './dashboard';
import type { Fixers } from './fixers';
import type { MergeQueueService } from './service';
import { queueLog, queueSetup, queueState } from './tab-state';
import type { SetupDeps, TabStateDeps } from './tab-state';

export type QueueIpcDeps = Omit<TabStateDeps, 'service' | 'fixers'> &
  Omit<SetupDeps, 'service'> & {
    fixers: Pick<Fixers, 'fixOf' | 'auto' | 'setAuto' | 'start' | 'forget'>;
    projectIds: () => string[];
    service: Pick<MergeQueueService, 'view' | 'repositories' | 'sharing' | 'activate' | 'deactivate' | 'pause' | 'resume' | 'retry' | 'cancel' | 'approve'>;
    dashboards: Pick<Dashboards, 'open' | 'input' | 'resize' | 'close'>;
  };

type Ipc = Pick<IpcMainLike, 'handle' | 'on'>;
type Handler = (event: unknown, projectId: unknown, ...args: unknown[]) => Promise<unknown>;

const LANDINGS: readonly QueueLanding[] = ['direct', 'integration', 'approve'];
const NOT_ON = { error: 'The merge queue of this project is not on.' };

/** A handler for a project the app knows. */
const forProject =
  (deps: QueueIpcDeps, run: (projectId: string, ...args: unknown[]) => unknown): Handler =>
  async (_event, projectId, ...args) => {
    if (typeof projectId !== 'string' || !deps.projectIds().includes(projectId)) return { error: 'There is no such project.' };
    try {
      return await run(projectId, ...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  };

function requestOf(value: unknown): MergeQueueRequest | null {
  const { repository, landing } = fieldsOf(value);
  const known = LANDINGS.find((one) => one === landing);
  return typeof repository === 'string' && repository && known ? { repository, landing: known } : null;
}

function entryActionOf(op: unknown, entryId: unknown): MergeQueueAction | null {
  if (typeof entryId !== 'string' || !entryId) return null;
  return op === 'retry' || op === 'cancel' || op === 'start-fixer' ? { op, entryId } : null;
}

function approvalOf(entryIds: unknown): MergeQueueAction | null {
  return isList(entryIds) && entryIds.every((id) => typeof id === 'string') ? { op: 'approve', entryIds } : null;
}

function actionOf(value: unknown): MergeQueueAction | null {
  const { op, entryId, entryIds, on } = fieldsOf(value);
  if (op === 'pause' || op === 'resume') return { op };
  if (op === 'approve') return approvalOf(entryIds);
  if (op === 'auto-fixer') return typeof on === 'boolean' ? { op, on } : null;
  return entryActionOf(op, entryId);
}

async function run({ service, fixers }: QueueIpcDeps, projectId: string, action: MergeQueueAction): Promise<void> {
  if (action.op === 'auto-fixer') fixers.setAuto(projectId, action.on);
  else if (action.op === 'start-fixer') await fixers.start(projectId, action.entryId);
  else if (action.op === 'retry' || action.op === 'cancel') await service[action.op](projectId, action.entryId);
  else if (action.op === 'approve') await service.approve(projectId, action.entryIds);
  else await service[action.op](projectId);
}

async function act(deps: QueueIpcDeps, projectId: string, value: unknown): Promise<unknown> {
  const action = actionOf(value);
  if (!action) return { error: 'This is not an action of the merge queue.' };
  await run(deps, projectId, action);
  return { ok: true };
}

async function activate({ service }: QueueIpcDeps, projectId: string, value: unknown): Promise<unknown> {
  const request = requestOf(value);
  return request ? service.activate(projectId, request) : { error: 'Choose a repository and how it lands.' };
}

function openDashboard({ service, dashboards }: QueueIpcDeps, projectId: string, size: unknown): unknown {
  const { enabled, repository } = service.view(projectId);
  return enabled && repository ? dashboards.open(repository, size) : NOT_ON;
}

function registerDashboard(ipcMain: Ipc, deps: QueueIpcDeps): void {
  const { dashboards } = deps;
  ipcMain.handle(
    'open-merge-queue-dashboard',
    forProject(deps, (projectId, size) => openDashboard(deps, projectId, size)),
  );
  ipcMain.on('merge-queue-dashboard-input', (_event, id, data) => {
    dashboards.input(id, data);
  });
  ipcMain.on('resize-merge-queue-dashboard', (_event, id, size) => {
    dashboards.resize(id, size);
  });
  ipcMain.on('close-merge-queue-dashboard', (_event, id) => {
    dashboards.close(id);
  });
}

export function registerMergeQueue(ipcMain: Ipc, deps: QueueIpcDeps): void {
  ipcMain.handle(
    'get-merge-queue',
    forProject(deps, (projectId) => queueState(deps, projectId)),
  );
  ipcMain.handle(
    'get-merge-queue-setup',
    forProject(deps, (projectId) => queueSetup(deps, projectId)),
  );
  ipcMain.handle(
    'activate-merge-queue',
    forProject(deps, (projectId, request) => activate(deps, projectId, request)),
  );
  ipcMain.handle(
    'deactivate-merge-queue',
    forProject(deps, async (projectId) => {
      await deps.service.deactivate(projectId);
      deps.fixers.forget(projectId);
      return { ok: true };
    }),
  );
  ipcMain.handle(
    'merge-queue-action',
    forProject(deps, (projectId, action) => act(deps, projectId, action)),
  );
  ipcMain.handle(
    'read-merge-queue-log',
    forProject(deps, (projectId, entryId) => (typeof entryId === 'string' && entryId ? queueLog(deps, projectId, entryId) : { error: 'This is not an entry of the queue.' })),
  );
  registerDashboard(ipcMain, deps);
}
