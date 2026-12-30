// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// subagent-activity.js — whether a Claude session has a subagent at work.
//
// While the main agent waits for a subagent (one launched in the background,
// above all) the CLI is idle, so the session shows no spinner although work
// goes on. Claude keeps each subagent beside the session's transcript:
//
//   <dir>/<session id>.jsonl                      the session
//   <dir>/<session id>/subagents/agent-<id>.jsonl  a subagent's transcript
//   <dir>/<session id>/subagents/agent-<id>.meta.json  { …, "finished": true }
//
// A subagent is at work while its meta.json does not say `finished` and its
// transcript was written recently: one left unfinished by a CLI that quit or
// crashed stops counting once it has been quiet for STALE_MS.

import fs from 'fs';
import path from 'path';
import { fieldsIn } from '../common/unknown-values';

// A subagent writes a record for every step; one quiet for this long is not working.
export const STALE_MS = 30 * 60 * 1000;

/** The parts of fs that subagentsRunning reads through (a test hands in its own). */
interface SubagentFs {
  readdirSync(dir: string): string[];
  readFileSync(file: string, encoding: 'utf8'): string;
  statSync(file: string): { mtimeMs: number };
}

export interface SubagentsRunningOptions {
  now?: number;
  staleMs?: number;
  fsImpl?: SubagentFs;
}

/** The folder of a session's subagents, from the session's transcript path. */
export function subagentsDirFor(transcriptFile: string | null | undefined): string | null {
  if (!transcriptFile) return null;
  return path.join(path.dirname(transcriptFile), path.basename(transcriptFile, '.jsonl'), 'subagents');
}

/** Whether a meta file is of a subagent that has not finished; not one that cannot be read. */
function isUnfinished(fsImpl: SubagentFs, metaFile: string): boolean {
  let meta: unknown;
  try {
    meta = JSON.parse(fsImpl.readFileSync(metaFile, 'utf8'));
  } catch {
    return false;
  }
  return !!meta && fieldsIn(meta).finished !== true;
}

/** When the last of these files changed; 0 when none can be looked at. */
function lastWritten(fsImpl: SubagentFs, files: string[]): number {
  let written = 0;
  for (const file of files) {
    try {
      written = Math.max(written, fsImpl.statSync(file).mtimeMs);
    } catch {
      // Not there: the other one says when.
    }
  }
  return written;
}

/** True when a subagent in `dir` is still working. */
export function subagentsRunning(dir: string | null | undefined, { now = Date.now(), staleMs = STALE_MS, fsImpl = fs }: SubagentsRunningOptions = {}): boolean {
  if (!dir) return false;
  let names: string[];
  try {
    names = fsImpl.readdirSync(dir);
  } catch {
    return false;
  }
  return names
    .filter((name) => name.endsWith('.meta.json'))
    .some((name) => {
      const metaFile = path.join(dir, name);
      if (!isUnfinished(fsImpl, metaFile)) return false;
      // The transcript moves with every step; the meta file only when it starts and ends.
      const written = lastWritten(fsImpl, [path.join(dir, name.replace(/\.meta\.json$/, '.jsonl')), metaFile]);
      return !!written && now - written <= staleMs;
    });
}
