// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a file of a commit or a comparison: the desktop's entries.
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import type { Choice, Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';

/** What the right side shows of the file: its change, the whole file at the revision, against the working file, or the
 * diffs of every file at once. */
export type FileMode = 'diff' | 'whole' | 'working' | 'all';

export interface FileActs {
  /** The repository's folder, for the absolute path. */
  readonly folder: string;
  readonly show: (mode: FileMode) => void;
  /** The file can be shown whole at a revision. */
  readonly whole: boolean;
  /** One side is a commit: it can be compared with the working file. */
  readonly working: boolean;
  readonly open: () => void;
  /** Marks it reviewed or not, while a review is under way. */
  readonly review: { readonly done: boolean; readonly mark: () => void } | null;
  /** Resets it to the commit; only for a commit of the History. */
  readonly reset: (() => void) | null;
  readonly copy: (text: string) => void;
  /** "Who changed it"; null where the computer cannot tell. */
  readonly who: (() => void) | null;
  /** The entries the preferences hide, by the desktop's names. */
  readonly hidden: Readonly<Record<string, unknown>>;
}

interface Entry {
  /** The desktop's name of it, by which the preferences hide it. */
  readonly id: string;
  readonly title: string;
  readonly run: () => void;
}

function views({ status }: FileChange, { show, whole, working, open }: FileActs): Entry[] {
  return [
    { id: 'viewDiff', title: 'View Diff', run: () => show('diff') },
    ...(whole ? [{ id: 'viewFileAtRevision', title: 'View File at this Revision', run: () => show('whole') }] : []),
    ...(working ? [{ id: 'viewDiffWithWorkingFile', title: 'View Diff with Working File', run: () => show('working') }] : []),
    ...(status === 'deleted' ? [] : [{ id: 'openFile', title: 'Open File', run: open }]),
  ];
}

function marked({ review }: FileActs): Entry[] {
  if (!review) return [];
  const title = review.done ? 'Mark as Not Reviewed' : 'Mark as Reviewed';
  return [{ id: 'markAsReviewed', title, run: review.mark }];
}

function changes(acts: FileActs): Entry[] {
  const { reset, who } = acts;
  const back = reset ? [{ id: 'resetFileToRevision', title: 'Reset File to this Revision…', run: reset }] : [];
  const asked = who ? [{ id: 'whoChanged', title: 'Who changed it', run: who }] : [];
  return [...marked(acts), ...back, ...asked];
}

function copies({ path }: FileChange, { folder, copy }: FileActs): Entry[] {
  return [
    { id: 'copyAbsolutePath', title: 'Copy Absolute File Path to Clipboard', run: () => copy(`${folder}/${path}`) },
    { id: 'copyRelativePath', title: 'Copy Relative File Path to Clipboard', run: () => copy(path) },
  ];
}

export async function openFileMenu(dialogs: Dialogs, file: FileChange, acts: FileActs): Promise<void> {
  const entries = [...views(file, acts), ...changes(acts), ...copies(file, acts)].filter((entry) => acts.hidden[entry.id] !== false);
  const choices: Choice[] = entries.map((entry, at) => ({ id: String(at), title: entry.title }));
  const chosen = await dialogs.pick({ title: plainText(file.path), choices });
  if (chosen !== null) entries[Number(chosen)]?.run();
}
