// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Claude Code writes beside a subagent's transcript, in agent-<id>.meta.json:
// its type, the task it was given and the model. The format is Claude Code's own:
// a field may be missing or change, and a subagent with none is known by its id.
import fs from 'node:fs';
import { redact } from './redact';
import { fieldsOf } from '../../common/unknown-values';
import type { ActivityAgent } from '../../../shared/src/activity-types';

const NAME_MAX = 100;
const TASK_MAX = 200;
/** How much of a task is looked at for secrets: more than is kept, so that the cut does not split one. */
const READ_MAX = 2000;

/** A field in one line, or null when there is no text in it. */
function lineOf(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const line = value.slice(0, READ_MAX).replace(/\s+/g, ' ').trim();
  const shown = redact(line);
  if (shown === '') return null;
  return shown.length > max ? `${shown.slice(0, max - 1)}…` : shown;
}

/** What is known of the subagent of a transcript; null when nothing is. */
export function agentMetaOf(transcript: string): ActivityAgent | null {
  if (!transcript.endsWith('.jsonl')) return null;
  let meta: Record<string, unknown>;
  try {
    meta = fieldsOf(JSON.parse(fs.readFileSync(transcript.replace(/\.jsonl$/, '.meta.json'), 'utf8')));
  } catch {
    return null;
  }
  const known = { type: lineOf(meta.agentType, NAME_MAX), task: lineOf(meta.description, TASK_MAX), model: lineOf(meta.model, NAME_MAX) };
  return Object.values(known).some((value) => value !== null) ? known : null;
}
