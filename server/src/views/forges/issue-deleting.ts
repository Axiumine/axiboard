// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the actions on an issue of GitHub and of GitLab share: one with nothing to ask, and deleting the issue.
import type { IssueAction } from './issue-service';

/** An action that takes no choice and no yes: the change is sent as it is. */
export const now = (params: Record<string, unknown>) => (): Promise<Record<string, unknown>> => Promise.resolve(params);

interface Deleted {
  readonly forge: 'GitHub' | 'GitLab';
  readonly number: number;
  /** The change to send after the yes. */
  readonly change: Record<string, unknown>;
}

/** Deleting an issue, asked as the desktop asks it: a yes first, as it is gone for good. */
export function deletingIssue({ forge, number, change }: Deleted): IssueAction {
  const text = `Delete issue #${number}? It goes from ${forge} for good, with its comments.`;
  return {
    title: 'Delete issue…',
    gone: true,
    ask: async (dialogs) => ((await dialogs.confirm({ title: 'Delete issue', text, yes: 'Delete', danger: true })) ? change : null),
  };
}
