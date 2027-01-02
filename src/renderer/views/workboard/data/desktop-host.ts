// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The table views' host in the app: window.api, and the window's own way to give a file.
import type { TablesHost } from './host';

function save(name: string, text: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function desktopTablesHost(openPlan?: () => void): TablesHost {
  const { api } = window;
  return {
    list: (projectId) => api.getWorkboardTables(projectId),
    manage: (projectId, request) => api.manageWorkboardTables(projectId, request),
    read: (projectId, tableId, page) => api.getWorkboardTable(projectId, tableId, page),
    change: (projectId, tableId, ops) => api.changeWorkboardTable(projectId, tableId, ops),
    history: (projectId, tableId) => api.getWorkboardTableHistory(projectId, tableId),
    revert: (projectId, changeId) => api.revertWorkboardChange(projectId, changeId),
    subscribe: (listener) => api.onWorkboardTablesChanged(listener),
    save,
    openLink: (url) => {
      void api.openExternal(url);
    },
    ...(openPlan && { openPlan }),
  };
}
