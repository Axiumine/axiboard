// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The section of a project's managed block that says how work lands, while its merge queue is on.

import { readSettings } from './settings';
import type { SettingsStore } from './settings';

export function briefSection(store: SettingsStore, projectId: string): string {
  const { enabled, repository, target } = readSettings(store, projectId);
  if (!enabled || !repository) return '';
  const branch = target ?? 'its target branch';
  return [
    '## How to land work',
    `The merge queue is on for ${repository}: commits reach ${branch} only through it, after its check has passed.`,
    `- Work in a worktree of your own, never in the main folder. start_session with worktree: "<branch>" and folder: "${repository}" starts a session in one, from the latest ${branch}.`,
    `- Commit there, then call land. Never push to ${branch}, and never use --no-verify.`,
    '- The outcome comes to you as a message. Go on with other work, or call wait_for_landing.',
    '- On a conflict call update_from_main, solve the files it names, git add them, git commit --no-edit, then call land. Never rebase.',
  ].join('\n');
}
