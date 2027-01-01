// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A task's output and state as text: the words of the desktop's task menu, and the output of a screen that draws no
// terminal of its own, as the phone app.

import type { TaskRun } from './remote/dto-actions';

// Colours, cursor moves and window titles: what a terminal draws, not text.
// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- escape sequences are what it takes out
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
// eslint-disable-next-line no-control-regex -- control characters are what it takes out
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** What a terminal shows of a line a progress bar redrew with \r: its last state. */
function lastState(line: string): string {
  let end = line.length;
  while (end > 0 && line[end - 1] === '\r') end -= 1;
  const shown = line.slice(0, end);
  return shown.slice(shown.lastIndexOf('\r') + 1);
}

/**
 * A task's terminal output as plain text: no escape sequences, and a line a
 * progress bar redrew with \r shows only its last state. Only the last
 * `maxChars` are kept.
 */
function plainOutput(raw: string | null | undefined, maxChars = 60000): string {
  const text = raw || '';
  const tail = text.length > maxChars ? text.slice(-maxChars) : text;
  return tail
    .replace(ANSI, '')
    .split('\n')
    .map((line) => lastState(line).replace(CONTROL, ''))
    .join('\n');
}

/** "running", "stopping…", "exited 0", "exited 1", "killed (SIGTERM)", "failed: …". */
function runStateLabel(run: Pick<TaskRun, 'running' | 'stopRequested' | 'signal' | 'error' | 'state'> & { exitCode?: number | null }): string {
  if (run.running) return run.stopRequested ? 'stopping…' : 'running';
  if (run.error) return `failed: ${run.error}`;
  if (run.signal) return `killed (${run.signal})`;
  if (run.exitCode !== null && run.exitCode !== undefined) return `exited ${String(run.exitCode)}`;
  return run.state || 'not running';
}

/** The state column of a task, as the desktop's task menu and log header say it. */
function taskStateText(run: Readonly<{ state?: string | undefined; exitCode?: number | null | undefined }> | null | undefined): string {
  if (!run) return '';
  if (run.state === 'running') return 'Running';
  if (run.state === 'failed') return run.exitCode == null ? 'Failed' : `Failed (${run.exitCode})`;
  if (run.state === 'exited') return run.exitCode == null ? 'Finished' : `Exited ${run.exitCode}`;
  if (run.state === 'stopped') return 'Stopped';
  return '';
}

/** Under a failed task's name: why it failed. */
function failedTaskText(run: Readonly<{ error?: string | null | undefined; exitCode?: number | null | undefined }> | null | undefined): string {
  return run?.error || (run?.exitCode != null ? `Task exited with code ${run.exitCode}.` : 'Task failed.');
}

export { failedTaskText, plainOutput, runStateLabel, taskStateText };
