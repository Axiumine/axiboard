// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the explorer does to files: each command asks what it needs, does it, and says what went wrong. Each answers
// whether the tree has to be read again.
import { failuresText, topLevelPicks, trashQuestion } from '@axiboard/shared/file-selection';
import { pasteTarget } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { isRecord } from '../../ui/record';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';

export interface Explorer {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly root: string;
}

/** What Copy or Cut took, to be pasted into any folder of the project. */
export interface Clip {
  readonly root: string;
  readonly rels: readonly string[];
  readonly mode: 'copy' | 'move';
}

async function reporting(dialogs: Dialogs, run: () => Promise<boolean>): Promise<boolean> {
  try {
    return await run();
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
    return true;
  }
}

/** A new file or folder in the folder the cursor is in. */
export function createEntry({ link, dialogs, root }: Explorer, at: FileEntry | null, kind: 'file' | 'folder'): Promise<boolean> {
  const folder = pasteTarget(at);
  return reporting(dialogs, async () => {
    const name = await dialogs.prompt({ title: kind === 'file' ? 'New file' : 'New folder', label: folder ? `In ${folder}/` : 'In the root folder' });
    if (!name?.trim()) return false;
    await act(link, 'create-project-entry', root, folder, name.trim(), kind);
    return true;
  });
}

export function renameEntry({ link, dialogs, root }: Explorer, entry: FileEntry): Promise<boolean> {
  return reporting(dialogs, async () => {
    const name = await dialogs.prompt({ title: 'Rename', initial: entry.name });
    if (!name?.trim() || name.trim() === entry.name) return false;
    await act(link, 'manage-project-entry', root, entry.relativePath, 'rename', name.trim());
    return true;
  });
}

export function duplicateEntry({ link, dialogs, root }: Explorer, entry: FileEntry): Promise<boolean> {
  return reporting(dialogs, async () => {
    await act(link, 'duplicate-project-entry', root, entry.relativePath);
    return true;
  });
}

export function pasteClip({ link, dialogs, root }: Explorer, clip: Clip, at: FileEntry | null): Promise<boolean> {
  const folder = pasteTarget(at);
  return reporting(dialogs, async () => {
    for (const rel of topLevelPicks(clip.rels)) await act(link, 'paste-project-entry', clip.root, rel, root, folder, clip.mode);
    return true;
  });
}

/** What trash-project-entries says it could not move. */
function failedOf(answer: unknown): { rel: string; error: string }[] {
  const failed: unknown[] = isRecord(answer) && Array.isArray(answer.failed) ? answer.failed : [];
  return failed.filter(isRecord).map((one) => ({ rel: String(one.rel), error: String(one.error) }));
}

/** Asks first, in the words of the desktop, then moves them to the Trash in one call. */
export function trashEntries({ link, dialogs, root }: Explorer, entries: readonly FileEntry[]): Promise<boolean> {
  const byRel = new Map(entries.map((entry) => [entry.relativePath, entry]));
  const rels = topLevelPicks(byRel.keys());
  if (!rels.length) return Promise.resolve(false);
  return reporting(dialogs, async () => {
    const question = trashQuestion(rels.map((rel) => ({ rel, isDir: byRel.get(rel)?.type === 'directory' })));
    const yes = await dialogs.confirm({ title: question.title, text: question.detail, yes: question.confirm, danger: true });
    if (!yes) return false;
    const failed = failedOf(await act(link, 'trash-project-entries', root, rels));
    if (failed.length) dialogs.notice(failuresText(failed), 'error');
    return true;
  });
}
