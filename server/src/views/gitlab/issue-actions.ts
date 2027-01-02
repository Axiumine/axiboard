// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The due date, the confidential mark, the lock of the discussion and deleting a GitLab issue, asked as the desktop asks
// them: a yes before an issue is deleted for good.
import type { IssueHead } from '@axiboard/shared/remote/dto-gitlab';
import type { Dialogs } from '../../ui/contract';
import { deletingIssue, now } from '../forges/issue-deleting';
import type { IssueAction } from '../forges/issue-service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isDate = (text: string): boolean => DATE.test(text) && !Number.isNaN(Date.parse(text));

/** Asks the date; an empty one takes it away. */
async function dueDate(dialogs: Dialogs, number: number, current: string): Promise<Record<string, unknown> | null> {
  const typed = await dialogs.prompt({ title: 'Due date', verb: 'set', label: 'YYYY-MM-DD; empty takes it away', initial: current });
  const date = typed?.trim();
  if (date === undefined || date === current) return null;
  if (date === '') return { kind: 'due-date', number };
  if (isDate(date)) return { kind: 'due-date', number, dueDate: date };
  dialogs.notice('Write the date as YYYY-MM-DD.', 'error');
  return null;
}

function writing({ number, dueDate: due, confidential, locked }: IssueHead): IssueAction[] {
  const current = due ?? '';
  return [
    { title: 'Due date…', ask: (dialogs) => dueDate(dialogs, number, current) },
    { title: confidential ? 'Confidentiality: turn off' : 'Confidentiality: turn on', ask: now({ kind: 'confidential', number, confidential: !confidential }) },
    { title: locked ? 'Unlock discussion' : 'Lock discussion', ask: now({ kind: locked ? 'unlock' : 'lock', number }) },
  ];
}

const deleting = ({ number }: IssueHead): IssueAction => deletingIssue({ forge: 'GitLab', number, change: { kind: 'delete', number, confirmed: true } });

export function gitlabActions(head: IssueHead): IssueAction[] {
  return [...(head.can.write ? writing(head) : []), ...(head.can.delete ? [deleting(head)] : [])];
}
