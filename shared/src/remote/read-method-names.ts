// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods of a phone that read something, `read-…`, sorted: method-names.ts has them among the others.

const READ_METHODS = [
  'read-agent-import',
  'read-agent-import-text',
  'read-agents-file',
  'read-computer-log',
  'read-download-chunk',
  'read-factory-job-file',
  'read-git-graph-avatar',
  'read-importable-subagent',
  'read-lens-piece',
  'read-listed-file',
  'read-merge-queue-log',
  'read-overview-source',
  'read-project-file',
  'read-project-file-chunk',
  'read-project-git-edit-file',
  'read-sent-file-chunk',
  'read-session-before',
  'read-session-entries',
  'read-session-tail',
  'read-squad-messages',
] as const;

export { READ_METHODS };
