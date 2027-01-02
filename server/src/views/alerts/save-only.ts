// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Save only" of a proposed change: the text goes to the file with no answer. It is written with no question only while
// the file holds what the change was proposed for, or what was saved since, as the editor saves over what it read.
import { diffsFrom, type PendingDiff } from '@axiboard/shared/ide-diffs';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { isHeld } from '../../ui/line-endings';
import { openDocument, saveDocument } from '../files/document';

export const pendingOf = async (link: Link): Promise<PendingDiff[]> => Object.values(diffsFrom(await link.request('list-pending-diffs')));

export const ANSWERED = 'Someone answered this change first.';

/** The first choice drops nothing. */
const CHOICES = [
  { id: 'keep', title: 'Keep editing' },
  { id: 'leave', title: 'Leave the file as it is', detail: 'Your text is not saved' },
  { id: 'overwrite', title: 'Overwrite it', detail: 'With your text' },
];

/** Answered while the text was written, as rejected on a phone: it must not reach the file. */
async function stillWaits(link: Link, { diffId }: PendingDiff): Promise<void> {
  if (!(await pendingOf(link)).some((one) => one.diffId === diffId)) throw new Error(ANSWERED);
}

interface Written {
  readonly text: string;
  /** What the file is expected to hold. */
  readonly base: string;
}

/** 'keep': the user goes on writing. */
type SaveOnly = 'saved' | 'keep' | 'left';

/** What to do with a file that may not be the one proposed for; with no choice made, the user goes on writing. */
async function askWhat(dialogs: Dialogs, title: string): Promise<'overwrite' | 'keep' | 'left'> {
  const choice = await dialogs.pick({ title, choices: CHOICES });
  if (choice === 'overwrite') return 'overwrite';
  return choice === 'leave' ? 'left' : 'keep';
}

/**
 * One the computer does not give as text, as one over 2 MB or an .svg, which it reads as a picture: whether it changed
 * cannot be told, so it is asked, and written with no version.
 */
async function saveUncompared({ link, dialogs }: { link: Link; dialogs: Dialogs }, diff: PendingDiff, text: string): Promise<SaveOnly> {
  const choice = await askWhat(dialogs, 'Whether the file changed cannot be told here');
  if (choice !== 'overwrite') return choice;
  await stillWaits(link, diff);
  const saved = await link.computer('save-file-for-panel', diff.oldFilePath, text);
  if (saved?.ok !== true) throw new Error(saved?.error ?? 'Could not save the file.');
  return 'saved';
}

export async function saveOnly({ link, dialogs }: { link: Link; dialogs: Dialogs }, diff: PendingDiff, { text, base }: Written): Promise<SaveOnly> {
  await stillWaits(link, diff);
  const ref = { filePath: diff.oldFilePath, anyPath: true };
  const now = await openDocument(link, ref, { create: true });
  if (now.kind !== 'text') return saveUncompared({ link, dialogs }, diff, text);
  if (now.missing) throw new Error('The file is not there: accept the change to make it.');
  let { version } = now;
  let changed = !isHeld(now.content, base);
  for (;;) {
    if (changed) {
      const choice = await askWhat(dialogs, 'The file changed on the computer');
      if (choice !== 'overwrite') return choice;
      await stillWaits(link, diff);
    }
    const saved = await saveDocument(link, ref, { content: text, version });
    if ('version' in saved) return 'saved';
    version = saved.changed;
    changed = true;
  }
}
