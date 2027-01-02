// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions and tasks by RAM, under the memory of the computer. Enter shows the processes of one.
import { useState, type ReactNode } from 'react';
import type { ProcessUsage } from '@axiboard/shared/process-usage';
import { usageNotes } from '@axiboard/shared/process-usage';
import type { Session } from '@axiboard/shared/remote/dto';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { FoldTable } from './fold-table';
import type { Mark, Marks } from './marks';
import { listStatus, memoryCard, type MemoryCard } from './memory';
import { taskLines } from './owner-lines';
import { readProjects, readSessions } from './reads';
import { TASK_COLUMNS, detailText } from './task-columns';
import { taskKeys } from './task-keys';
import { useTaskActions } from './use-task-actions';

export interface TasksTabProps {
  readonly data: ProcessUsage;
  readonly marks: Marks;
  readonly mark: Mark;
  readonly focused: boolean;
  /** The last reading failed. */
  readonly failed: boolean;
  readonly reload: () => void;
}

const NO_SESSIONS: ReadonlyMap<string, Session> = new Map();

function MemoryHead({ card }: { readonly card: MemoryCard }): ReactNode {
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={`${card.values}   ${card.percent} ${card.percentLabel}`} tone="text" />
      <Message text={card.key} />
      <Message text={card.slices.map((slice) => `${slice.label} ${slice.value}`).join(' · ')} tone="text" />
      <Message text={card.hint} />
    </box>
  );
}

export function TasksTab({ data, marks, mark, focused, failed, reload }: TasksTabProps): ReactNode {
  const loaded = useLoaded('processes:sessions', readSessions, ['projects-changed']);
  const sessions = loaded.data ?? NO_SESSIONS;
  const projects = useLoaded('processes:projects', readProjects, ['projects-changed']).data ?? [];
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<string>();
  const lines = taskLines(data, { sessions, marks, open });
  const current = lines.find((line) => line.key === selected);
  useKeys(focused, taskKeys(current, useTaskActions({ sessions, projects, mark, reload })));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <MemoryHead card={memoryCard(data, sessions)} />
      <Message text={`By RAM · ${listStatus(data, failed)}`} tone="accent" />
      <FoldTable items={lines} columns={TASK_COLUMNS} focused={focused} folds="owner" onSelect={setSelected} setOpen={setOpen} />
      <Message text={detailText(current)} />
      {usageNotes(data).map((note) => (
        <Message key={note} text={note} />
      ))}
    </box>
  );
}
