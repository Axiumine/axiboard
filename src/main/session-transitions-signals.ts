// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the transcripts of a Claude project folder tell of a fork or a plan-accept (session-transitions.ts).
import fs from 'fs';

/** The first fields of a transcript row that tell a fork or a plan-accept apart. */
interface TranscriptEntry {
  type?: string;
  forkedFrom?: { sessionId: string };
  planContent?: unknown;
  slug?: string;
  sessionId?: string;
}

export interface NewSessionSignals {
  forkedFrom: string | null;
  planContent: boolean;
  slug: string | null;
  parentSessionId: string | null;
  hasSnapshots: boolean;
}

const SLUG = /"slug"\s*:\s*"([^"]+)"/;
const SLUGS = /"slug"\s*:\s*"([^"]+)"/g;

const noSignals = (): NewSessionSignals => ({ forkedFrom: null, planContent: false, slug: null, parentSessionId: null, hasSnapshots: false });

/** Takes into `signals` what one row says. */
function takeRow(entry: TranscriptEntry, signals: NewSessionSignals): void {
  if (entry.forkedFrom) signals.forkedFrom = entry.forkedFrom.sessionId;
  if (entry.planContent) signals.planContent = true;
  if (entry.slug && !signals.slug) signals.slug = entry.slug;
  // --fork-session copies messages with original sessionId
  if (entry.sessionId && !signals.parentSessionId) signals.parentSessionId = entry.sessionId;
}

/** Read first few lines of a new .jsonl to extract signals.
 *  Skips file-history-snapshot lines which can be very large (tens of KB)
 *  and reads up to 512KB to find the first user/assistant entry. */
export function readNewSessionSignals(filePath: string): NewSessionSignals {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(524288);
    const bytesRead = fs.readSync(fd, buf, 0, 524288, 0);
    fs.closeSync(fd);
    const head = buf.toString('utf8', 0, bytesRead);
    const lines = head.split('\n').filter(Boolean);
    const signals = noSignals();
    for (const line of lines) {
      const entry = JSON.parse(line) as TranscriptEntry;
      // Skip snapshot lines — they carry no fork/session signals
      if (entry.type === 'file-history-snapshot') { signals.hasSnapshots = true; continue; }
      takeRow(entry, signals);
      // Stop after finding a user or assistant message
      if (entry.type === 'user' || entry.type === 'assistant') break;
    }
    return signals;
  } catch {
    return noSignals();
  }
}

/** Read tail of old session file for ExitPlanMode and slug */
function readOldSessionTail(filePath: string): { hasExitPlanMode: boolean; slug: string | null } {
  try {
    const stat = fs.statSync(filePath);
    const size = stat.size;
    const readSize = Math.min(size, 8192);
    const buf = Buffer.alloc(readSize);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buf, 0, readSize, size - readSize);
    fs.closeSync(fd);
    const tail = buf.toString('utf8');
    const hasExitPlanMode = tail.includes('ExitPlanMode');
    // Extract slug from tail (last occurrence)
    const last = tail.match(SLUGS)?.at(-1);
    const slug = last === undefined ? null : SLUG.exec(last)?.[1] ?? null;
    return { hasExitPlanMode, slug };
  } catch {
    return { hasExitPlanMode: false, slug: null };
  }
}

/** Whether nothing that names a source, a slug or a plan has been written yet. */
export function isSilent(signals: NewSessionSignals): boolean {
  return !signals.forkedFrom && !signals.parentSessionId && !signals.slug && !signals.planContent;
}

/** Whether a transcript was last written more than an hour ago; false when it cannot be told. */
export function isStale(filePath: string): boolean {
  try {
    return Date.now() - fs.statSync(filePath).mtimeMs > 3600000;
  } catch {
    return false;
  }
}

/** A fork's file as the CLI writes it: its own id on every row and snapshots, and nothing that names a source, a slug or
 *  a plan. The file's own id is not a source. */
function isBareForkFile(signals: NewSessionSignals, newId: string): boolean {
  const namesNoSource = !signals.forkedFrom && (!signals.parentSessionId || signals.parentSessionId === newId);
  return signals.hasSnapshots && namesNoSource && !signals.slug && !signals.planContent;
}

/** Whether the transcript `newId` is of a fork started from `forkFrom`. */
export function matchesFork(signals: NewSessionSignals, forkFrom: string, newId: string): boolean {
  // Fork: forkedFrom.sessionId is the session it was forked from
  if (signals.forkedFrom === forkFrom) return true;
  // --fork-session: new file's parentSessionId matches the forkFrom source,
  // and the new file's name (newId) differs from both our PTY id and the source
  if (signals.parentSessionId === forkFrom && newId !== forkFrom) return true;
  return isBareForkFile(signals, newId);
}

/** Plan-accept: shared slug + planContent + old session has ExitPlanMode */
export function isPlanAccept(signals: NewSessionSignals, oldFilePath: string, newFilePath: string): boolean {
  if (!signals.planContent || !signals.slug) return false;
  const oldTail = readOldSessionTail(oldFilePath);
  if (!oldTail.hasExitPlanMode || oldTail.slug !== signals.slug) return false;
  // Temporal check: new file created within 30s of old file's last modification
  try {
    const oldMtime = fs.statSync(oldFilePath).mtimeMs;
    const newMtime = fs.statSync(newFilePath).mtimeMs;
    return Math.abs(newMtime - oldMtime) < 30000;
  } catch {
    return false;
  }
}
