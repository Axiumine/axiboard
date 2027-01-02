// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who a call of update_tables is for, what it asks the user before it takes much away, and what it leaves in the list of
// what the session changed. The rules are those of the boards (../tools-access.ts).
import type { Author } from '../../../../shared/src/workboard/types';
import { quoted, visible } from '../../manage/confirm-text';
import type { Outcome } from '../../manage/confirmations';
import { workboard } from '../current';
import type { Where } from '../tools-access';
import { fail } from '../tools-args';
import type { TableService } from './service';

const NOT_DONE: Record<Exclude<Outcome, 'yes'>, string> = {
  no: 'The user said no, so nothing was done.',
  timeout: 'The user did not answer in time, so nothing was done.',
  cancelled: 'The call was cancelled, so nothing was done.',
  closed: 'The question was closed without an answer, so nothing was done.',
};

export interface TableCall extends Omit<Where, 'service'> {
  tables: TableService;
  by: Author;
  signal?: AbortSignal | undefined;
}

export interface Question {
  title: string;
  table: string;
  what: string;
}

export async function ask({ host, callerId, by, signal }: TableCall, { title, table, what }: Question): Promise<void> {
  const asked = host.confirmations().request(
    {
      sessionId: callerId,
      from: quoted(by.name),
      tool: 'update_tables',
      title,
      details: [
        { label: 'Table', value: visible(table) },
        { label: 'What goes', value: what },
      ],
    },
    signal ? { signal } : {},
  );
  const outcome = await (asked?.answer ?? fail('A question of yours already waits for the user: call again once it is answered.'));
  if (outcome !== 'yes') fail(NOT_DONE[outcome]);
}

/** Puts the change among those the session made, where the user sees them and undoes them too. */
export function logged({ callerId, projectId }: TableCall, changeId: string, summary: string): void {
  workboard.log?.record({ sessionId: callerId, projectId, tool: 'update_tables', op: 'change_workboard', targetType: 'workboard', targetId: changeId, targetProjectId: projectId, before: {}, after: { done: summary } });
}
