// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One task's run with its output, which follows what the task writes.
import { useEffect, useState } from 'react';
import type { TaskRun, TaskRunAnswer } from '@axiboard/shared/remote/dto-actions';
import { useEngineEvent, useLoaded } from '../../ui/hooks';
import { isRecord } from '../../ui/record';

/** The most output kept of what came after the run was read. */
const TAIL = 200_000;

export interface Run {
  /** undefined while it is read; null when the task has not run. */
  readonly run: TaskRun | null | undefined;
  readonly output: string;
  /** Why the folder or the task is refused. */
  readonly error: string | null;
  readonly reload: () => void;
}

/** The run of an answer: undefined while there is none to tell of. */
function runOf(data: TaskRunAnswer | undefined): TaskRun | null | undefined {
  if (data === null) return null;
  return data && 'label' in data ? data : undefined;
}

export function useTaskRun(folder: string, label: string): Run {
  const read = useLoaded(`${folder}\n${label}`, (link) => link.request('get-task-run', folder, label));
  const [tail, setTail] = useState('');
  const { data, reload } = read;
  useEffect(() => setTail(''), [data]);
  useEngineEvent(({ event, args }) => {
    const [first, second, chunk] = args;
    if (event === 'task-output' && first === folder && second === label && typeof chunk === 'string') setTail((was) => (was + chunk).slice(-TAIL));
    if (event === 'task-state-changed' && isRecord(first) && first.projectPath === folder && first.label === label) reload();
  });
  const refused = data && !('label' in data) ? data.error : null;
  const run = runOf(data);
  return { run, output: `${run?.output ?? ''}${tail}`, error: read.error ?? refused, reload };
}
