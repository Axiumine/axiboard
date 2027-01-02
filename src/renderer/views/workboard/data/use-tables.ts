// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of a project's tables and one table, for the views: read when shown and again when they change.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { TableList } from '../../../../../shared/src/workboard/data/answers';
import { messageOf } from '../../../../common/unknown-values';
import type { TablesHost } from './host';
import { TableModel, type TableState } from './table-model';

export function useTableList(host: TablesHost, projectId: string): { list: TableList | null; error: string | null; reload: () => void } {
  const [list, setList] = useState<TableList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    host.list(projectId).then(
      (answer) => {
        if ('error' in answer) setError(answer.error);
        else {
          setList(answer);
          setError(null);
        }
      },
      (cause: unknown) => setError(messageOf(cause)),
    );
  }, [host, projectId]);
  useEffect(() => {
    reload();
    return host.subscribe((change) => {
      if (change.projectId === null || change.projectId === projectId) reload();
    });
  }, [host, projectId, reload]);
  return { list, error, reload };
}

export function useTable(host: TablesHost, projectId: string, tableId: string): { model: TableModel; state: TableState | null; error: string | null } {
  const model = useMemo(() => new TableModel(host, projectId, tableId), [host, projectId, tableId]);
  const state = useSyncExternalStore(model.subscribe, model.state);
  const error = useSyncExternalStore(model.subscribe, model.error);
  useEffect(() => {
    void model.load();
    return host.subscribe((change) => {
      const isAbout = change.tableId === tableId && (change.projectId === null || change.projectId === projectId);
      if (isAbout) void model.refresh();
    });
  }, [host, projectId, tableId, model]);
  return { model, state, error };
}
