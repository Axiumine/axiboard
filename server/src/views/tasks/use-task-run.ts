// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One task's run, its output written into a terminal as the task writes it.
import { useEffect, useState, type RefObject } from 'react';
import type { TaskRun } from '@axiboard/shared/remote/dto-actions';
import { useEngineEvent, useLoaded } from '../../ui/hooks';
import { isRecord } from '../../ui/record';
import type { TerminalHandle } from '../../ui/terminal-box';
import { createTaskFeed } from './task-feed';

export interface Run {
  /** undefined while it is read; null when the task has not run. */
  readonly run: TaskRun | null | undefined;
  readonly error: string | null;
  readonly reload: () => void;
}

export function useTaskRun(folder: string, label: string, screen: RefObject<TerminalHandle | null>): Run {
  const { data, error, reload } = useLoaded(`${folder}\n${label}`, (link) => link.computer('get-task-run', folder, label));
  const [feed] = useState(() => createTaskFeed(() => screen.current));
  useEffect(() => {
    if (data !== undefined) feed.read(data);
  }, [feed, data]);
  useEngineEvent(({ event, args }) => {
    const [first, second, chunk] = args;
    if (event === 'task-output' && first === folder && second === label && typeof chunk === 'string') feed.chunk(chunk);
    if (event === 'task-state-changed' && isRecord(first) && first.projectPath === folder && first.label === label) {
      feed.started(first.startedAt);
      reload();
    }
  });
  return { run: data, error, reload };
}
