// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// IDE diffs waiting for an answer: a Claude session started with IDE emulation asks to change a file and waits until
// someone accepts or rejects it, in the window, on a phone or in Axiboard Server (the first answer wins).
import { isList } from './is-record';

type PendingDiff = {
  sessionId: string;
  diffId: string;
  oldFilePath: string;
  oldContent: string;
  newContent: string;
  tabName: string;
  openedAt?: number;
};

type PendingDiffs = Record<string, PendingDiff>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A diff as the computer tells of it; null without its ids. */
function diffOf(sessionId: unknown, diffId: unknown, data: Record<string, unknown>): PendingDiff | null {
  if (typeof diffId !== 'string' || typeof sessionId !== 'string') return null;
  const { oldFilePath, oldContent, newContent, tabName, openedAt } = data;
  const diff = { sessionId, diffId, oldFilePath: textOf(oldFilePath), oldContent: textOf(oldContent), newContent: textOf(newContent), tabName: textOf(tabName) };
  return typeof openedAt === 'number' ? { ...diff, openedAt } : diff;
}

/** list-pending-diffs, for a program that connects after a diff opened. */
function diffsFrom(list: unknown): PendingDiffs {
  const diffs: PendingDiffs = {};
  for (const one of isList(list) ? list : []) {
    if (!isRecord(one)) continue;
    const diff = diffOf(one['sessionId'], one['diffId'], one);
    if (diff) diffs[diff.diffId] = diff;
  }
  return diffs;
}

function without(diffs: PendingDiffs, keep: (diff: PendingDiff) => boolean): PendingDiffs {
  const next = Object.fromEntries(Object.entries(diffs).filter(([, diff]) => keep(diff)));
  return Object.keys(next).length === Object.keys(diffs).length ? diffs : next;
}

function opened(diffs: PendingDiffs, args: readonly unknown[]): PendingDiffs {
  const [sessionId, diffId, data] = args;
  if (!isRecord(data)) return diffs;
  const diff = diffOf(sessionId, diffId, { ...data, openedAt: Date.now() });
  return diff ? { ...diffs, [diff.diffId]: diff } : diffs;
}

/** A session got another id: its diffs go with it. */
function moved(diffs: PendingDiffs, args: readonly unknown[]): PendingDiffs {
  const [oldId, newId] = args;
  if (typeof newId !== 'string' || !Object.values(diffs).some((diff) => diff.sessionId === oldId)) return diffs;
  return Object.fromEntries(Object.entries(diffs).map(([id, diff]) => [id, diff.sessionId === oldId ? { ...diff, sessionId: newId } : diff]));
}

/** One desktop event applied to the pending diffs. Returns the same object when nothing changed. */
function applyDiffEvent(diffs: PendingDiffs, event: string, args: readonly unknown[]): PendingDiffs {
  switch (event) {
    case 'mcp-open-diff':
      return opened(diffs, args);
    case 'mcp-diff-resolved':
    case 'mcp-close-tab':
      return without(diffs, (diff) => diff.diffId !== args[1]);
    case 'mcp-close-all-diffs':
    case 'process-exited':
      // A session that ends answers its diffs on the desktop without a word.
      return without(diffs, (diff) => diff.sessionId !== args[0]);
    case 'session-detected':
    case 'session-forked':
      return moved(diffs, args);
    default:
      return diffs;
  }
}

export { diffsFrom, applyDiffEvent };
export type { PendingDiff, PendingDiffs };
