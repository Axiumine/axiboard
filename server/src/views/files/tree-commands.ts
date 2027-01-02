// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the explorer does to files: each command asks what it needs, does it, and says what went wrong. Each answers
// whether the tree has to be read again.
import { failuresText, topLevelPicks, trashQuestion } from '@axiboard/shared/file-selection';
import { parentRelative, pasteTarget } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import path from 'node:path';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { isRecord } from '../../ui/record';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import type { Preferences } from '../../ui/preferences';
import { followMove, followTrash } from './tree-follow';

export interface Explorer {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly root: string;
  /** The editor tabs are kept there. */
  readonly preferences: Preferences;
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
    const where = folder ? `In ${folder}/` : 'In the root folder';
    const [title, example] = kind === 'file' ? (['New file', 'notes.md'] as const) : (['New folder', 'docs'] as const);
    const name = await dialogs.prompt({ title, label: `${where}. A name such as ${example}`, verb: 'create' });
    if (!name?.trim()) return false;
    await act(link, 'create-project-entry', root, folder, name.trim(), kind);
    return true;
  });
}

/** A rename and a move are the window's calls, not a phone's: with them the engine takes the unsaved text along. */
export async function renameTo({ link, root, preferences }: Explorer, rel: string, name: string): Promise<void> {
  const answer = await link.computer('manage-project-entry', root, rel, 'rename', name);
  if (!answer?.ok) throw new Error(answer?.error ?? 'Could not complete the file action.');
  followMove(preferences, { from: path.join(root, rel), to: path.join(root, parentRelative(rel), name), root });
}

/** Moves the entry `rel` of the folder `from` into `folder` of the tree; throws why it did not. */
export async function moveEntry({ link, root, preferences }: Explorer, from: string, rel: string, folder: string): Promise<void> {
  const answer = await link.computer('paste-project-entry', from, rel, root, folder, 'move');
  if (!answer?.ok) throw new Error(answer?.error ?? 'Could not move it.');
  followMove(preferences, { from: path.join(from, rel), to: path.join(root, folder, path.basename(rel)), root });
}

export function renameEntry(explorer: Explorer, entry: FileEntry): Promise<boolean> {
  const { dialogs } = explorer;
  return reporting(dialogs, async () => {
    const name = await dialogs.prompt({ title: 'Rename', label: 'New name', verb: 'rename', initial: entry.name });
    if (!name?.trim() || name.trim() === entry.name) return false;
    await renameTo(explorer, entry.relativePath, name.trim());
    return true;
  });
}

export function duplicateEntry({ link, dialogs, root }: Explorer, entry: FileEntry): Promise<boolean> {
  return reporting(dialogs, async () => {
    await act(link, 'duplicate-project-entry', root, entry.relativePath);
    return true;
  });
}

export function pasteClip(explorer: Explorer, clip: Clip, at: FileEntry | null): Promise<boolean> {
  const { link, dialogs, root } = explorer;
  const folder = pasteTarget(at);
  return reporting(dialogs, async () => {
    for (const rel of topLevelPicks(clip.rels)) {
      if (clip.mode === 'move') await moveEntry(explorer, clip.root, rel, folder);
      else await act(link, 'paste-project-entry', clip.root, rel, root, folder, clip.mode);
    }
    return true;
  });
}

/** What trash-project-entries says it could not move. */
function failedOf(answer: unknown): { rel: string; error: string }[] {
  const failed = isRecord(answer) ? [answer.failed].flat() : [];
  return failed.filter(isRecord).map((one) => ({ rel: String(one.rel), error: String(one.error) }));
}

/** Asks first, in the words of the desktop, then moves them to the Trash in one call. */
export function trashEntries({ link, dialogs, root, preferences }: Explorer, entries: readonly FileEntry[]): Promise<boolean> {
  const byRel = new Map(entries.map((entry) => [entry.relativePath, entry]));
  const rels = topLevelPicks(byRel.keys());
  if (!rels.length) return Promise.resolve(false);
  return reporting(dialogs, async () => {
    const question = trashQuestion(rels.map((rel) => ({ rel, isDir: byRel.get(rel)?.type === 'directory' })));
    const yes = await dialogs.confirm({ title: question.title, text: question.detail, yes: question.confirm, danger: true });
    if (!yes) return false;
    const failed = failedOf(await act(link, 'trash-project-entries', root, rels));
    if (failed.length) dialogs.notice(failuresText(failed), 'error');
    const moved = rels.filter((rel) => failed.every((one) => one.rel !== rel));
    await followTrash(
      link,
      preferences,
      moved.map((rel) => path.join(root, rel)),
    );
    return true;
  });
}
