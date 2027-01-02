// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Workboard tab asks of the main process (src/common/ipc/workboard-api.d.ts). Every argument comes from a page and is
// looked at here; what is wrong, or fails, is answered with `{ error }`.
import type { WorkboardsRequest } from '../../common/ipc/workboard-api';
import { isRecord } from '../../../shared/src/workboard/fields';
import { isOp, type BoardOp } from '../../../shared/src/workboard/ops';
import type { WidgetRequest } from '../../../shared/src/workboard/widgets/requests';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { WorkboardService } from './service';
import { WorkboardError } from './error';

const wrong = (what: string): never => {
  throw new WorkboardError(`${what} is missing or wrong.`);
};
const text = (value: unknown, what: string): string => (typeof value === 'string' && value ? value : wrong(what));

const ON_ONE = new Set(['update', 'duplicate', 'remove', 'restore']);
export function boardsRequest(value: unknown): WorkboardsRequest {
  if (!isRecord(value)) return wrong('The request');
  const isKnown = value['do'] === 'create' || value['do'] === 'removed' || (ON_ONE.has(String(value['do'])) && typeof value['boardId'] === 'string');
  return isKnown ? (value as WorkboardsRequest) : wrong('The request');
}

const NEEDS: Readonly<Record<string, (request: Record<string, unknown>) => boolean>> = {
  read: ({ data }) => isRecord(data),
  act: ({ data, action }) => isRecord(data) && isRecord(action),
  list: ({ query }) => typeof query === 'string' && query.length <= 500,
  make: ({ fields }) => isRecord(fields),
};
export function widgetRequest(value: unknown): WidgetRequest {
  if (!isRecord(value) || typeof value['widget'] !== 'string') return wrong('The request');
  return NEEDS[String(value['do'])]?.(value) ? (value as WidgetRequest) : wrong('The request');
}

export const opsOf = (value: unknown): BoardOp[] => (Array.isArray(value) && value.every(isOp) ? value : wrong('A change'));

export function registerWorkboard(ipcMain: Pick<IpcMainLike, 'handle'>, service: WorkboardService, { guarded }: Pick<Wrappers, 'guarded'>): void {
  const { store } = service;
  ipcMain.handle(
    'get-workboards',
    guarded((projectId: unknown) => ({ boards: store.boards(service.placeOf(text(projectId, 'The project'), { session: null, name: '' }).project.id) })),
  );
  ipcMain.handle(
    'manage-workboards',
    guarded((projectId: unknown, request: unknown) => service.manage(text(projectId, 'The project'), boardsRequest(request))),
  );
  ipcMain.handle(
    'get-workboard',
    guarded((projectId: unknown, boardId: unknown, since: unknown) => {
      const [project, board] = [text(projectId, 'The project'), text(boardId, 'The board')];
      return typeof since === 'number' ? store.since(project, board, since) : store.read(project, board);
    }),
  );
  ipcMain.handle(
    'change-workboard',
    guarded((projectId: unknown, boardId: unknown, ops: unknown) => service.change(text(projectId, 'The project'), text(boardId, 'The board'), opsOf(ops))),
  );
  ipcMain.handle(
    'get-workboard-history',
    guarded((projectId: unknown, boardId: unknown) => {
      const [project, board] = [text(projectId, 'The project'), text(boardId, 'The board')];
      return { deleted: store.deleted(project, board), changes: store.agentChanges(project, board) };
    }),
  );
  ipcMain.handle(
    'revert-workboard-change',
    guarded((projectId: unknown, changeId: unknown) => service.revert(text(projectId, 'The project'), text(changeId, 'The change'))),
  );
  ipcMain.handle(
    'workboard-widget',
    guarded((projectId: unknown, request: unknown) => service.widget(text(projectId, 'The project'), widgetRequest(request))),
  );
  ipcMain.handle(
    'add-workboard-asset',
    guarded((projectId: unknown, name: unknown, bytes: unknown) => service.addAsset(text(projectId, 'The project'), text(name, 'The name'), bytes instanceof Uint8Array ? bytes : wrong('The picture'))),
  );
  ipcMain.handle(
    'read-workboard-asset',
    guarded((projectId: unknown, path: unknown) => service.readAsset(text(projectId, 'The project'), text(path, 'The path'))),
  );
}
