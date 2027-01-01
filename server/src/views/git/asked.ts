// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the palette's Git commands ask Changes to do as it opens on a repository (front.tsx): its commit panel, and the
// Push Branch, Create Branch and Stash dialogs, as the History and the Changes open them.
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { useAskedOnce } from '../../ui/asked';
import type { ViewTarget } from '../../ui/contract';
import type { ActionDialog } from './action-dialog';
import { actsOn } from './acts';
import { createBranchDialog, type DialogFacts } from './commit-dialogs';
import { attempt } from './failure';
import { readRemoteFacts } from './menu-facts';
import type { Runner } from './runner';
import { push, type Sync } from './sync';
import { stashPushDialog } from './tree-dialogs';
import type { ActionSlot } from './use-action-slot';
import { useReach } from './use-row-menu';
import type { Versions } from './vcs';

interface Opening {
  readonly versions: Versions;
  readonly repos: readonly Repository[];
  readonly runner: Runner;
  readonly slot: ActionSlot;
  /** Opens the commit panel of a repository. */
  readonly commit: (folder: string) => void;
}

interface Dialog {
  readonly title: string;
  readonly make: (facts: DialogFacts, repo: Repository) => ActionDialog;
}

const headOf = (repo: Repository): string => repo.head ?? '';

const DIALOGS: ReadonlyMap<string, Dialog> = new Map([
  ['branch', { title: 'Create Branch', make: (facts: DialogFacts, repo: Repository) => createBranchDialog(facts, { hash: headOf(repo), shortHash: headOf(repo).slice(0, 7), parents: [] }) }],
  ['stash', { title: 'Stash', make: (facts: DialogFacts) => stashPushDialog(facts) }],
]);

/** Opens a dialog of the repository in the view's room for one, once what it needs of it is read. */
async function show(sync: Sync, repo: Repository, { title, make }: Dialog): Promise<void> {
  const { link, dialogs, id, vcs, runner, slot, copy } = sync;
  await attempt(dialogs, title, async () => {
    const facts = await readRemoteFacts({ link, id, folder: repo.path, hg: vcs === 'hg' });
    const dialog = make(facts, repo);
    const seen = { branch: repo.branch ?? null, head: headOf(repo) };
    slot.show(dialog, actsOn({ link, dialogs, runner, copy, id, folder: repo.path, seen }, dialog.yes));
  });
}

export function useAskedGit(focusOn: ViewTarget['focusOn'], { versions, repos, runner, slot, commit }: Opening): void {
  const { link, dialogs, copy } = useReach();
  useAskedOnce(focusOn, 'act', repos.length > 0, (act) => {
    // The repository chosen in the palette: nothing is done on another one.
    const repo = repos.find((one) => one.path === focusOn?.['repo']);
    if (!repo) {
      dialogs.notice('That repository is not in this project any more', 'error');
      return;
    }
    const sync: Sync = { link, dialogs, id: versions.id, vcs: versions.vcs, runner, slot, copy };
    const dialog = DIALOGS.get(act);
    if (act === 'commit') commit(repo.path);
    else if (act === 'push') void push(sync, repo);
    else if (dialog) void show(sync, repo, dialog);
  });
}
