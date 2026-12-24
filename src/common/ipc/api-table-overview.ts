// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's members of window.api, a part of API_TABLE (api-table.ts).
// Their handlers are in src/main/overview/ipc.ts (those of a tab's window in src/main/ipc/windows.ts, and of what is asked
// before an Overview that was not saved is lost in src/main/app/unsaved-overviews.ts), their types in overview-api.d.ts.

export const OVERVIEW_TABLE = {
  getOverviewLayout: { kind: 'invoke', channel: 'get-overview-layout', args: ['projectId'] },
  saveOverviewLayout: { kind: 'invoke', channel: 'save-overview-layout', args: ['projectId', 'layout', 'revision'] },
  resetOverviewLayout: { kind: 'invoke', channel: 'reset-overview-layout', args: ['projectId'] },
  readOverviewSource: { kind: 'invoke', channel: 'read-overview-source', args: ['projectId', 'source', 'opts'] },
  seeProject: { kind: 'invoke', channel: 'see-project', args: ['projectId', 'inView'] },
  getChosenRemotes: { kind: 'invoke', channel: 'get-chosen-remotes', args: [] },
  setChosenRemote: { kind: 'invoke', channel: 'set-chosen-remote', args: ['choice', 'isOld'] },
  askTabWindow: { kind: 'invoke', channel: 'ask-tab-window', args: ['tab', 'action', 'sources'] },
  onTabWindowAction: { kind: 'on', channel: 'tab-window-action', args: ['action', 'sources'] },
  tabWindowReady: { kind: 'send', channel: 'tab-window-ready', args: [] },
  setOverviewUnsaved: { kind: 'send', channel: 'set-overview-unsaved', args: ['unsaved'] },
  onOverviewCloseAsked: { kind: 'on', channel: 'overview-close-asked', args: [] },
  answerOverviewClose: { kind: 'send', channel: 'answer-overview-close', args: ['answer'] },
  onOverviewLayoutChanged: { kind: 'on', channel: 'overview-layout-changed', args: ['projectId'] },
  onOverviewSourceChanged: { kind: 'on', channel: 'overview-source-changed', args: ['projectId', 'sources'] },
  onChosenRemoteChanged: { kind: 'on', channel: 'chosen-remote-changed', args: ['projectId', 'service', 'path', 'remote'] },
} as const;
