// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lines of a job's log: their kinds, groups and times (part of actions-model.ts). No DOM, no Node.
import type { LogLine } from './actions-types';
import { textOf } from './text-of';

// GitHub's marks: `##[group]` in a job's log, `[group]` too in a step's.
const LOG_MARK = /^(?:##)?\[(group|endgroup|error|warning|notice|command|debug|section)]/;

/** group, endgroup, error, warning, notice, command, debug, section or plain. */
function logLineKind(line: string): string {
  return LOG_MARK.exec(textOf(line || ''))?.[1] ?? 'plain';
}

/** A log line without its ##[kind] mark. */
function logLineText(line: string): string {
  return textOf(line || '').replace(LOG_MARK, '');
}

const LOG_TIME = /^\uFEFF?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|\.\d+Z)) ?/;

/**
 * The lines of a log as { kind, text, group, time }: what is between
 * ##[group] and ##[endgroup] belongs to the group's line (`group` is that
 * line's index), so a view can fold it; `time` is the timestamp GitHub puts
 * in front of each line, when the log has them.
 */
function logLines(text: string): LogLine[] {
  const lines = textOf(text || '')
    .replace(/\n$/, '')
    .split('\n');
  const out: LogLine[] = [];
  let open: number | null = null;
  for (const raw of lines) {
    const stamp = LOG_TIME.exec(raw);
    const line = stamp ? raw.slice(stamp[0].length) : raw.replace(/^\uFEFF/, '');
    const time = stamp?.[1] ?? null;
    const kind = logLineKind(line);
    if (kind === 'endgroup') {
      open = null;
      continue;
    }
    if (kind === 'group') {
      out.push({ kind, text: logLineText(line), group: null, time });
      open = out.length - 1;
      continue;
    }
    out.push({ kind, text: logLineText(line), group: open, time });
  }
  return out;
}

/**
 * What a finished step without a log says (GitHub answers 404 for both):
 * while its job runs, the log is not ready yet; once the job is over, the
 * run's logs were deleted or have expired.
 */
function missingStepLog(jobActive: boolean): string {
  return jobActive ? "GitHub does not have this step's log yet. Try again in a moment." : "GitHub has no log for this step: the run's logs were deleted, or they have expired.";
}

/** A log line's time as the clock on this computer reads it, "18:06:38" ('' without one). */
function logTime(time: string | null | undefined): string {
  // GitHub writes seven digits after the second: not every engine reads more than three.
  const d = time ? new Date(textOf(time).replace(/(\.\d{3})\d+/, '$1')) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

export { logLineKind, logLineText, logLines, missingStepLog, logTime };
