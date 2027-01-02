// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods of a phone that save something, `save-…`, sorted: method-names.ts has them among the others.

const SAVE_METHODS = [
  'save-activity-setting',
  'save-agent-action',
  'save-agent-export-to',
  'save-agent-skill',
  'save-agent-squad',
  'save-agent-trial',
  'save-factory-settings',
  'save-file-draft',
  'save-installer',
  'save-listed-file',
  'save-overview-layout',
  'save-project-brief',
  'save-project-file',
  'save-project-git-edit-file',
  'save-session-attachment',
  'save-unattended-settings',
] as const;

export { SAVE_METHODS };
