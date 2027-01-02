// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of the row under the History's cursor, and what its entries reach: the dialogs, the engine and the other
// views.
import { compareBase } from '@axiboard/shared/git-compare';
import { plainRow, type RepoRow } from '@axiboard/shared/git-multi-history';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { useContext } from 'react';
import type { Link } from '../../link/link';
import { useCopy, useProgramCopy } from '../../ui/clipboard';
import type { Dialogs, Navigation } from '../../ui/contract';
import { messageOf, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { PreferencesContext, type Preferences } from '../../ui/preferences';
import { actsOn, type ActsOn } from './acts';
import { attempt } from './failure';
import type { ForgePlace } from './forge-links';
import type { History } from './graph-data';
import type { BranchPicks } from './history-picks';
import { openRowMenu } from './graph-menu';
import type { Ticks } from './graph-ticks';
import { readMenuFacts, type MenuFacts } from './menu-facts';
import { wordedDialog, type Immediate, type MenuDoes } from './menu-model';
import { interactiveRebase, openRepoTerminal } from './repo-terminal';
import type { Runner } from './runner';
import { leaveBranch, showBranch } from './scope';
import type { ActionSlot } from './use-action-slot';
import type { Versions } from './vcs';

export interface RowMenuKeys {
  readonly projectId: string;
  readonly versions: Versions;
  readonly history: History;
  readonly repos: readonly Repository[];
  readonly ticks: Ticks;
  readonly runner: Runner;
  readonly slot: ActionSlot;
  readonly current: () => RepoRow | null;
  /** The branches a repository shows, for "Select in Branches Dropdown". */
  readonly picksOf: (folder: string) => BranchPicks;
}

/** What the shell gives the entries. */
export interface Reach {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly preferences: Preferences;
  /** Says that it copied. */
  readonly copy: (text: string) => unknown;
  /** Says nothing, for what copies beside something else. */
  readonly quietCopy: (text: string) => void;
}

export function useReach(): Reach {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const copy = useCopy();
  const quietCopy = useProgramCopy();
  return { link, dialogs, navigation, preferences, copy, quietCopy };
}

/** An action with no dialog: its question, the checkout still the one asked about, then the run. */
async function runNow(on: ActsOn, { question, onHead, ...action }: Immediate): Promise<void> {
  const { dialogs, runner, folder } = on;
  if (question) {
    const { title, text, yes, danger = false } = question;
    if (!(await dialogs.confirm({ title: plainText(title), text: plainText(text), yes, danger }))) return;
  }
  if (onHead) {
    const moved = await actsOn(on, action.label).moved().catch(messageOf);
    if (moved) {
      dialogs.notice(moved, 'error');
      return;
    }
  }
  await runner.act({ folder, ...action });
}

/** A forge's view where the repository is on that forge: a view of another would show the project's first one. */
function forgeOf({ link, navigation }: Reach, projectId: string, folder: string): MenuDoes['forge'] {
  return async (place: ForgePlace, otherwise) => {
    const answer = await link.request('get-project-forges', projectId).catch(() => null);
    const isThere = answer?.repositories?.some((repo) => repo.path === folder && repo[place.service]) === true;
    if (isThere) navigation.open(place.viewId, { projectId, folder, focusOn: place.focusOn });
    else otherwise();
  };
}

interface Opened {
  readonly keys: RowMenuKeys;
  readonly folder: string;
  readonly facts: MenuFacts;
}

function doesOf(reach: Reach, { keys, folder, facts }: Opened): MenuDoes {
  const { link, dialogs, navigation, preferences, copy, quietCopy } = reach;
  const { projectId, versions, runner, slot } = keys;
  const { id } = versions;
  const on: ActsOn = { link, dialogs, runner, copy, id, folder, seen: facts.head };
  const terminal = { link, dialogs, navigation, preferences };
  return {
    link,
    dialogs,
    copy,
    open: (dialog) => {
      const shown = wordedDialog(facts.hg, dialog);
      slot.show(shown, actsOn(on, shown.yes));
    },
    run: (action) => runNow(on, action),
    interactive: (params) => interactiveRebase({ ...terminal, copy: quietCopy }, { id, folder }, params),
    terminal: () => attempt(dialogs, 'Terminal', () => openRepoTerminal(terminal, { id, folder })),
    impact: (against, ref) => navigation.open('knowledge.graph', { projectId, folder, focusOn: { tab: 'impact', against, ...(ref ? { ref } : {}) } }),
    changes: () => {
      leaveBranch(projectId);
      navigation.open('git.changes', { projectId, folder });
    },
    branchChanges: () => {
      showBranch(projectId, folder);
      navigation.open('git.changes', { projectId, folder });
    },
    forge: forgeOf(reach, projectId, folder),
    picks: keys.picksOf(folder),
  };
}

async function openFor(reach: Reach, keys: RowMenuKeys, row: RepoRow): Promise<void> {
  const { versions, history, repos, ticks } = keys;
  const { folder } = row;
  const rows = history.merged.rows;
  const read = { slices: history.slices, configs: history.configs, rows };
  const facts = await readMenuFacts({ link: reach.link, id: versions.id, folder, hg: versions.vcs === 'hg' }, read, repos);
  const baseKey = compareBase(null, ticks.ticked);
  await openRowMenu({
    id: versions.id,
    shown: row,
    row: plainRow(row),
    facts,
    does: doesOf(reach, { keys, folder, facts }),
    repository: `${versions.id}\n${folder}`,
    base: rows.find((one) => one.hash === baseKey) ?? null,
    ticked: ticks.ticked.has(row.hash),
    compare: (chosen) => ticks.compare(rows, chosen),
    tick: () => ticks.tick(row.hash),
  });
}

/** Opens the menu of the row under the cursor. */
export function useRowMenu(keys: RowMenuKeys): () => void {
  const reach = useReach();
  return () => {
    const row = keys.current();
    if (row) void attempt(reach.dialogs, 'Actions', () => openFor(reach, keys, row));
  };
}
