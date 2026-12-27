// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What differs from what the user last reviewed, as the dialog shows it, and
// the review itself. A script leaves no text in the database: its new lines are
// read from the disk here, masked, and go no further than the answer.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { AgentSetupFile, AgentSetupLine } from '../../common/ipc/agent-setup-api';
import { compareEntries, fingerprint } from './compare';
import type { SetupChange, SetupEntry, SetupLine } from './compare';
import { isUnread, wasChanged } from './folder-state';
import { maskScript } from './mask';
import type { FolderSetup } from './read';
import type { SetupFile } from './store';

export interface Pending {
  folder: string;
  /** The file, by its path from the folder. */
  name: string;
  /** The same, as it is shown. */
  shown: string;
  current: SetupEntry[];
  change: SetupChange;
}

/** The files of a folder that differ from what is kept of it; one that cannot be read is left out. */
export function pendingIn(folder: string, prefix: string, row: Map<string, SetupFile>, setup: FolderSetup): Pending[] {
  return [...new Set([...row.keys(), ...setup.files.keys()])].flatMap((name) => {
    if (isUnread(setup.unread, name)) return [];
    const current = setup.files.get(name) ?? [];
    const change = compareEntries(row.get(name)?.base ?? [], current);
    return change ? [{ folder, name, shown: prefix + name, current, change }] : [];
  });
}

/** How many of its files wait for a review. For the ones that were not opened, what the last check found holds. */
export function countWaiting(row: Map<string, SetupFile>, setup: FolderSetup): number {
  const unopened = [...row].filter(([name, file]) => isUnread(setup.unread, name) && wasChanged(file));
  return pendingIn('', '', row, setup).length + unopened.length;
}

/** One text for what is shown: the files and what each says now. */
export function reviewHash(pending: readonly Pending[]): string {
  const state = pending.map(({ folder, name, current }) => [folder, name, fingerprint(current)]);
  return crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

/** Takes what a file says now as reviewed. */
export function accept(row: Map<string, SetupFile>, { name, current }: Pending): void {
  if (current.length) row.set(name, { base: current, told: fingerprint(current) });
  else row.delete(name);
}

function scriptLines(file: string): string[] {
  try {
    return maskScript(fs.readFileSync(file, 'utf8'));
  } catch {
    // Gone since it was compared: the review will answer that it changed.
    return [];
  }
}

function lineOf({ sign, line, text }: SetupLine, script: () => string[]): AgentSetupLine {
  const shown = text ?? (sign === '-' ? 'removed line' : (script()[line - 1] ?? ''));
  return { sign, text: shown, ...(line ? { line } : {}) };
}

export function fileOf({ folder, name, shown, change }: Pending): AgentSetupFile {
  const absolute = path.join(folder, name);
  let read: string[] | null = null;
  const script = (): string[] => (read ??= scriptLines(absolute));
  return { path: shown, absolute, status: change.status, reordered: change.reordered, lines: change.lines.map((line) => lineOf(line, script)) };
}
