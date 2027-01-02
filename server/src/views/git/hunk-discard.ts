// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Discarding one hunk of a file's unstaged changes: its lines go back to the staged version in the working file. Git
// takes them out itself, with a patch of the file's own bytes, while the diff is still the one the hunk was shown in.
// Lines are picked in Git's diffs alone, so Mercurial never comes here.
import type { DiffHunk } from '@axiboard/shared/git-diff-model';
import { stageOutcome } from '@axiboard/shared/git-staging';
import { basename } from 'node:path';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { attempt } from './failure';

export interface HunkAsked {
  readonly id: string;
  readonly folder: string;
  readonly path: string;
  /** Names the diff the hunk was shown in. */
  readonly diffId: string;
  readonly hunk: DiffHunk;
}

/** The lines the hunk adds and removes, by their places in the diff. */
const changedIn = ({ lines }: DiffHunk): number[] => lines.filter((line) => line.kind === 'add' || line.kind === 'remove').map((line) => line.index);

async function takeOut(link: Link, { id, folder, path, diffId, hunk }: HunkAsked): Promise<void> {
  const outcome = stageOutcome(await link.computer('stage-project-git-lines', id, folder, path, 'discard', diffId, changedIn(hunk)));
  if (!outcome.ok) throw new Error(outcome.error);
}

/** Asks, then discards. Answers whether the file was written. */
export async function discardHunk({ link, dialogs }: { readonly link: Link; readonly dialogs: Dialogs }, asked: HunkAsked): Promise<boolean> {
  const yes = await dialogs.confirm({
    title: `Discard this hunk of “${plainText(basename(asked.path))}”?`,
    text: `${plainText(asked.hunk.header)}\nIts lines go back to the staged version. This cannot be undone.`,
    yes: 'Discard Changes',
    danger: true,
  });
  return yes ? await attempt(dialogs, 'Could not discard', () => takeOut(link, asked)) : false;
}
