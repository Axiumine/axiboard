// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Locking, pinning and deleting a GitHub issue, each asked as the desktop asks it: why a conversation is locked, and a
// yes before an issue is deleted for good.
import { ISSUE_LOCK_REASONS } from '@axiboard/shared/issues-model';
import type { GithubIssueHead } from '@axiboard/shared/remote/dto-issues';
import type { Dialogs } from '../../ui/contract';
import type { IssueAction } from '../forges/issue-service';

const NO_REASON = '';

async function lock(dialogs: Dialogs, issueId: string): Promise<Record<string, unknown> | null> {
  const choices = ISSUE_LOCK_REASONS.map(([reason, label]) => ({ id: reason ?? NO_REASON, title: label }));
  const reason = await dialogs.pick({ title: 'Lock conversation', choices });
  if (reason === null) return null;
  return { kind: 'lock', issueId, ...(reason === NO_REASON ? {} : { reason }) };
}

const now = (params: Record<string, unknown>) => (): Promise<Record<string, unknown>> => Promise.resolve(params);

function writing(head: GithubIssueHead): IssueAction[] {
  const issueId = head.id;
  const locking: IssueAction = head.locked ? { title: 'Unlock conversation', ask: now({ kind: 'unlock', issueId }) } : { title: 'Lock conversation…', ask: (dialogs) => lock(dialogs, issueId) };
  return [locking, { title: head.pinned ? 'Unpin issue' : 'Pin issue', ask: now({ kind: head.pinned ? 'unpin' : 'pin', issueId }) }];
}

function deleting(head: GithubIssueHead): IssueAction {
  const text = `Delete issue #${head.number}? It goes from GitHub for good, with its comments.`;
  return {
    title: 'Delete issue…',
    gone: true,
    ask: async (dialogs) => ((await dialogs.confirm({ title: 'Delete issue', text, yes: 'Delete', danger: true })) ? { kind: 'delete', issueId: head.id, confirmed: true } : null),
  };
}

export function githubActions(head: GithubIssueHead): IssueAction[] {
  return [...(head.can.write ? writing(head) : []), ...(head.can.delete ? [deleting(head)] : [])];
}
