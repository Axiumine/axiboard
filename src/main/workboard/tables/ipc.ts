// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Tables view asks of the main process (src/common/ipc/workboard-tables-api.d.ts). Every argument comes from a
// page and is looked at here; what is wrong, or fails, is answered with `{ error }`.
import type { ManageTablesRequest } from '../../../common/ipc/workboard-tables-api';
import type { PageRequest } from '../../../../shared/src/workboard/data/answers';
import { isTableOp, type TableOp } from '../../../../shared/src/workboard/data/ops';
import { isRecord } from '../../../../shared/src/workboard/fields';
import type { IpcMainLike, Wrappers } from '../../ipc/handler-types';
import { WorkboardError } from '../error';
import type { TableService } from './service';

const wrong = (what: string): never => {
  throw new WorkboardError(`${what} is missing or wrong.`);
};
const text = (value: unknown, what: string): string => (typeof value === 'string' && value ? value : wrong(what));
const opsOf = (value: unknown): TableOp[] => (Array.isArray(value) && value.every(isTableOp) ? value : wrong('A change'));

const NEEDS: Readonly<Record<string, (request: Record<string, unknown>) => boolean>> = {
  create: ({ name, def, records }) => (name === undefined || typeof name === 'string') && (def === undefined || isRecord(def)) && (records === undefined || (Array.isArray(records) && records.every(isRecord))),
  import: ({ text: given }) => typeof given === 'string',
  duplicate: ({ tableId }) => typeof tableId === 'string',
  remove: ({ tableId }) => typeof tableId === 'string',
  restore: ({ tableId }) => typeof tableId === 'string',
  export: ({ tableId, format }) => typeof tableId === 'string' && (format === 'csv' || format === 'json'),
};
function manageRequest(value: unknown): ManageTablesRequest {
  if (!isRecord(value) || !Object.hasOwn(NEEDS, String(value['do']))) return wrong('The request');
  return NEEDS[String(value['do'])]?.(value) ? (value as ManageTablesRequest) : wrong('The request');
}

const whole = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined);
function pageOf(value: unknown): PageRequest {
  const given = isRecord(value) ? value : {};
  const [offset, limit, since] = [whole(given['offset']), whole(given['limit']), whole(given['since'])];
  return { ...(offset !== undefined && { offset }), ...(limit !== undefined && { limit }), ...(since !== undefined && { since }) };
}

export function registerTables(ipcMain: Pick<IpcMainLike, 'handle'>, service: TableService, { guarded }: Pick<Wrappers, 'guarded'>): void {
  const project = (value: unknown): string => text(value, 'The project');
  const table = (value: unknown): string => text(value, 'The table');
  ipcMain.handle(
    'get-workboard-tables',
    guarded((projectId: unknown) => service.list(project(projectId))),
  );
  ipcMain.handle(
    'manage-workboard-tables',
    guarded((projectId: unknown, request: unknown) => service.manage(project(projectId), manageRequest(request))),
  );
  ipcMain.handle(
    'get-workboard-table',
    guarded((projectId: unknown, tableId: unknown, page: unknown) => service.read(project(projectId), table(tableId), pageOf(page))),
  );
  ipcMain.handle(
    'change-workboard-table',
    guarded((projectId: unknown, tableId: unknown, ops: unknown) => service.change(project(projectId), table(tableId), opsOf(ops))),
  );
  ipcMain.handle(
    'get-workboard-table-history',
    guarded((projectId: unknown, tableId: unknown) => service.history(project(projectId), table(tableId))),
  );
}
