// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods whose view is not written yet (parity.test.ts). Empty before a release: a name leaves this list when the
// interface calls it, or goes to excluded.ts with its reason.

export const PENDING: readonly string[] = [
  'add-project-file-bytes',
  'adopt-plan',
  'append-plan-item',
  'edit-plan-item',
  'find-folder-repositories',
  'get-active-sessions',
  'get-active-terminals',
  'get-folder-git-status',
  'get-git-graph-file-at-revision',
  'get-knowledge-settings',
  'get-plans',
  'get-projects-root',
  'get-send-targets',
  'get-session-last-message',
  'get-session-previews',
  'get-sidebar-counts',
  'get-worktree-settings',
  'knowledge-ingest-traces',
  'list-folder-env-files',
  'read-sent-file-chunk',
  'resolve-schedule-launch',
  'save-project-brief',
  'save-session-attachment',
  'search-sessions',
  'send-notification',
  'set-pinned-order',
  'set-starred-order',
  'trust-git-graph-repo-config',
  'unfit-terminal',
  'upload-project-file-chunk',
  'upload-sent-file-chunk',
];
