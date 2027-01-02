// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entries of the History's menu, with the desktop's words and ids, and what choosing one does.
import { hgWorded } from '@axiboard/shared/vcs-words';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import type { ActionDialog } from './action-dialog';
import type { Interactive } from './branch-dialogs';
import type { ForgePlace } from './forge-links';
import type { BranchPicks } from './history-picks';

/** The menus of the desktop, whose entries its preferences can hide. */
export type Category = 'commit' | 'uncommittedChanges' | 'branch' | 'remoteBranch' | 'tag' | 'stash';

export interface MenuEntry {
  readonly id: string;
  readonly category: Category;
  readonly title: string;
  readonly run: () => unknown;
}

interface Question {
  readonly title: string;
  readonly text: string;
  readonly yes: string;
  readonly danger?: boolean;
}

export interface Immediate {
  /** What is said of it while it runs. */
  readonly label: string;
  readonly actionId: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly question?: Question;
  /** It acts on what is checked out: not run when that changed meanwhile. */
  readonly onHead?: boolean;
}

export interface MenuDoes {
  readonly link: Link;
  readonly dialogs: Dialogs;
  /** Opens a dialog over the History. */
  readonly open: (dialog: ActionDialog) => void;
  /** An action with no dialog, after its question. */
  readonly run: (action: Immediate) => Promise<void>;
  readonly copy: (text: string) => unknown;
  readonly interactive: Interactive;
  /** Opens a terminal in the repository. */
  readonly terminal: () => unknown;
  /** Opens the impact of a change in Node Knowledge: the uncommitted work, or what came since a commit. */
  readonly impact: (against: 'uncommitted' | 'since', ref: string) => void;
  /** Opens the Changes of the repository. */
  readonly changes: () => void;
  /** Opens them on all that its checked-out branch has more than its main branch. */
  readonly branchChanges: () => void;
  /** Opens a view of the repository's forge, or `otherwise` where the repository is not on it. */
  readonly forge: (place: ForgePlace, otherwise: () => void) => Promise<void>;
  /** The branches of the repository that the History shows. */
  readonly picks: BranchPicks;
}

/** An entry of one menu, under the id the desktop's preferences hide it by. */
export const entry = (category: Category, id: string, title: string, run: () => unknown): MenuEntry => ({ id, category, title, run });

/** Git's words, in Mercurial's when the views are on it. */
export const worded = (hg: boolean, title: string): string => (hg ? hgWorded(title) : title);

/** A dialog's title and button in those words. */
export const wordedDialog = (hg: boolean, dialog: ActionDialog): ActionDialog => ({ ...dialog, title: worded(hg, dialog.title), yes: worded(hg, dialog.yes) });
