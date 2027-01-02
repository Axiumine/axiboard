// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api about what sessions do besides their terminals: what they await, what they changed, what they continue, their pull
// requests, until when they are set aside, the apps outside Axiboard with tools like theirs, and the CLIs the user added. Part of API_TABLE (api-table.ts), in a
// file of its own.

export const SESSIONS_TABLE = {
  // The end of a conversation, and where it starts in it (src/main/ipc/sessions.ts).
  readSessionEnd: { kind: 'invoke', channel: 'read-session-end', args: ['sessionId', 'count'] },
  readSessionPlace: { kind: 'invoke', channel: 'read-session-place', args: ['sessionId', 'cursor', 'shown', 'messages'] },
  // What a session whose turn is over waits for (src/main/session-awaiting.ts, src/common/ipc/session-quiet-api.d.ts).
  onSessionAwaiting: { kind: 'on', channel: 'session-awaiting', args: ['sessionId', 'awaiting', 'background'] },
  // What sessions change and show with their tools (src/main/ipc/session-changes.ts, src/common/ipc/session-changes-api.d.ts).
  getChangedSessions: { kind: 'invoke', channel: 'get-changed-sessions', args: [] },
  getSessionChanges: { kind: 'invoke', channel: 'get-session-changes', args: ['sessionId'] },
  undoSessionChange: { kind: 'invoke', channel: 'undo-session-change', args: ['sessionId', 'changeId'] },
  onSessionChangesChanged: { kind: 'on', channel: 'session-changes-changed', args: ['sessionIds'] },
  onOpenInApp: { kind: 'on', channel: 'open-in-app', args: ['request'] },
  // The questions of sessions that wait for the user's yes (src/main/ipc/confirmations.ts, src/common/ipc/confirmations-api.d.ts).
  getConfirmations: { kind: 'invoke', channel: 'get-confirmations', args: [] },
  answerConfirmation: { kind: 'invoke', channel: 'answer-confirmation', args: ['id', 'yes'] },
  getAskedPermission: { kind: 'invoke', channel: 'get-asked-permission', args: ['sessionId'] },
  answerPermission: { kind: 'invoke', channel: 'answer-permission', args: ['sessionId', 'callId', 'yes'] },
  confirmationInSight: { kind: 'invoke', channel: 'confirmation-in-sight', args: ['id', 'isInSight'] },
  onConfirmationsChanged: { kind: 'on', channel: 'confirmations-changed', args: ['open'] },
  // A session that continues another one (src/main/app/handoff-wiring.ts, src/common/ipc/handoff-answers.d.ts).
  getHandoffs: { kind: 'invoke', channel: 'get-handoffs', args: [] },
  planHandoff: { kind: 'invoke', channel: 'plan-handoff', args: ['sessionId'] },
  writeHandoff: { kind: 'invoke', channel: 'write-handoff', args: ['sessionId'] },
  onHandoffsChanged: { kind: 'on', channel: 'handoffs-changed', args: [] },
  // The map of the sessions (src/main/ipc/session-map.ts, src/common/ipc/session-map-api.d.ts).
  getSessionMap: { kind: 'invoke', channel: 'get-session-map', args: ['sessionIds', 'missing'] },
  // The pull requests of the sessions (src/main/app/session-pull-requests-wiring.ts, src/common/ipc/session-pull-requests-api.d.ts).
  getSessionPullRequests: { kind: 'invoke', channel: 'get-session-pull-requests', args: [] },
  linkPullRequest: { kind: 'invoke', channel: 'link-pull-request', args: ['sessionId', 'address'] },
  unlinkPullRequest: { kind: 'invoke', channel: 'unlink-pull-request', args: ['sessionId', 'url'] },
  onSessionPullRequestsChanged: { kind: 'on', channel: 'session-pull-requests-changed', args: [] },
  // The sessions set aside until later (src/main/app/session-later-wiring.ts, src/common/ipc/session-later-api.d.ts).
  getSessionsLater: { kind: 'invoke', channel: 'get-sessions-later', args: [] },
  setSessionLater: { kind: 'invoke', channel: 'set-session-later', args: ['sessionId', 'later'] },
  onSessionsLaterChanged: { kind: 'on', channel: 'sessions-later-changed', args: [] },
  // The apps outside Axiboard that may use its tools (src/main/ipc/external-apps.ts, src/common/ipc/external-apps-api.d.ts).
  getExternalApps: { kind: 'invoke', channel: 'external-apps-state', args: [] },
  setExternalAppsOn: { kind: 'invoke', channel: 'external-apps-set-on', args: ['isOn'] },
  addExternalApp: { kind: 'invoke', channel: 'external-apps-add', args: ['spec'] },
  updateExternalApp: { kind: 'invoke', channel: 'external-apps-update', args: ['id', 'spec'] },
  renewExternalApp: { kind: 'invoke', channel: 'external-apps-renew', args: ['id'] },
  removeExternalApp: { kind: 'invoke', channel: 'external-apps-remove', args: ['id'] },
  onExternalAppsChanged: { kind: 'on', channel: 'external-apps-changed', args: [] },
  // The CLIs the user added, which a terminal starts (src/main/ipc/other-clis.ts, src/common/ipc/other-clis-api.d.ts).
  getOtherClis: { kind: 'invoke', channel: 'get-other-clis', args: [] },
  saveOtherCli: { kind: 'invoke', channel: 'save-other-cli', args: ['id', 'spec'] },
  removeOtherCli: { kind: 'invoke', channel: 'remove-other-cli', args: ['id'] },
  onOtherClisChanged: { kind: 'on', channel: 'other-clis-changed', args: [] },
} as const;
