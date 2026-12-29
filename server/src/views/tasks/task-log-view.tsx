// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One task's output, followed, with Stop, Restart and a line of input.
import type { ReactNode } from 'react';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { runStateLabel } from '@axiboard/shared/task-output';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { LogText, Message, type Tone } from '../../ui/kit';
import { sendLine, taskCommand } from './tasks-data';
import { useTaskRun, type Run } from './use-task-run';

function useLogKeys(focused: boolean, task: { folder: string; label: string }, { run, reload }: Run): void {
  const { link, dialogs, navigation } = useShell();
  const host = { link, dialogs };
  const keys: KeyBinding[] = [{ key: 'escape', label: 'back', run: () => navigation.close() }];
  if (run) keys.push({ key: 'r', label: 'restart', run: () => void taskCommand(host, 'restart-task', task).then(reload) });
  if (run?.running) keys.push({ key: 'i', label: 'send input', run: () => void sendLine(host, task) });
  if (run?.running && !run.stopRequested) keys.push({ key: 'x', label: 'stop', run: () => void taskCommand(host, 'stop-task', task).then(reload) });
  useKeys(focused, keys);
}

function stateOf({ run, error }: Run): string {
  if (error) return error;
  if (run === null) return 'This task has not run since the computer started.';
  return run ? runStateLabel(run) : 'Loading…';
}

function toneOf({ run, error }: Run): Tone {
  if (error) return 'danger';
  return run?.running ? 'ok' : 'muted';
}

function Log({ folder, label, focused }: Readonly<{ folder: string; label: string; focused: boolean }>): ReactNode {
  const read = useTaskRun(folder, label);
  useLogKeys(focused, { folder, label }, read);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${label} · ${shortProjectPath(folder)}`} tone="accent" />
      <Message text={stateOf(read)} tone={toneOf(read)} />
      {read.run ? <LogText text={read.output} focused={focused} empty="No output yet." /> : null}
    </box>
  );
}

export function TaskLogView({ target, focused }: ViewProps): ReactNode {
  const { folder } = target;
  const label = target.focusOn?.label;
  if (!folder || !label) return <Message text="Choose a task in Tasks." />;
  return <Log key={`${folder}\n${label}`} folder={folder} label={label} focused={focused} />;
}
