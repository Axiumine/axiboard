// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row of the History offers, as the desktop's menus do: comparing, the actions of its commit, stash or
// uncommitted changes, those of its branches and tags, and a terminal in its repository. A menu entry the desktop's
// preferences hide (contextMenuActionsVisibility) is not offered.
import { compareLabel } from '@axiboard/shared/git-compare';
import type { ArchiveTarget } from '@axiboard/shared/git-graph-actions';
import { isRecord } from '@axiboard/shared/is-record';
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import type { Choice } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { attempt, refused } from './failure';
import { commitEntries, stashEntries, uncommittedEntries, type RowAsked } from './menu-commit';
import { entry, type Category, type MenuEntry } from './menu-model';
import { refEntries, type RefExtras } from './menu-refs';

export interface RowMenu extends RowAsked {
  /** The project's id, scoped to Mercurial when its views are on it. */
  readonly id: string;
  /** The row as the History holds it: its key, which ticks and compares. */
  readonly shown: RepoRow;
  /** The other commit "Compare with" starts from, of the same repository. */
  readonly base: RepoRow | null;
  readonly ticked: boolean;
  readonly compare: (rows: readonly RepoRow[]) => void;
  readonly tick: () => void;
}

/** A name of the Branches list, which is on no row of its own. */
export type RefMenu = Pick<RowMenu, 'id' | 'facts' | 'does' | 'repository'> & { readonly row: Pick<RepoRow, 'folder' | 'refs' | 'sha' | 'shortHash'> };

async function archive({ does: { link, dialogs }, id, row }: RefMenu, target: ArchiveTarget): Promise<void> {
  const format = await dialogs.pick({
    title: plainText(`Archive of ${target.suggestedName}`),
    choices: [
      { id: 'zip', title: 'zip' },
      { id: 'tar', title: 'tar' },
    ],
  });
  if (!format) return;
  await attempt(dialogs, 'Create Archive', async () => {
    const answer = refused(await link.request('create-git-graph-archive', id, row.folder, { ...target, format: format === 'tar' ? 'tar' : 'zip' }));
    dialogs.notice(`Archive created: ${answer.absPath ?? 'in the Downloads folder of this computer'}`);
  });
}

/** A release's notes can be long: they are read in the dialog over the History. */
async function tagDetails({ does: { link, dialogs, open }, id, row }: RefMenu, name: string): Promise<void> {
  await attempt(dialogs, 'Tag details', async () => {
    const { tag } = refused(await link.request('get-git-graph-tag-details', id, row.folder, name));
    const email = tag.email ? ` <${tag.email}>` : '';
    const who = tag.tagger ? `\nTagger: ${tag.tagger}${email}` : '';
    const date = tag.date ? `\nDate: ${new Date(tag.date).toLocaleString('en-GB')}` : '';
    const message = tag.message.trim() ? `\n\n${tag.message.trim()}` : '';
    const body = `Commit: ${tag.commitHash.slice(0, 10)}${who}${date}${message}`;
    open({ title: `Tag ${name}`, yes: 'Close', body, fields: () => [], submit: () => Promise.resolve(null) });
  });
}

function compareEntries({ shown, base, ticked, compare, tick }: RowMenu): MenuEntry[] {
  const category: Category = shown.kind === 'uncommitted' ? 'uncommittedChanges' : 'commit';
  const other = base && base.hash !== shown.hash && base.folder === shown.folder ? [entry(category, 'compareWithSelected', `Compare with ${compareLabel(base)}`, () => compare([base, shown]))] : [];
  return [...other, entry(category, 'selectForCompare', ticked ? 'Unselect for Compare' : 'Select for Compare', tick)];
}

const extrasOf = (menu: RefMenu): RefExtras => ({ tagDetails: (name) => tagDetails(menu, name), archive: (target) => archive(menu, target) });

function entriesOfRow(menu: RowMenu): MenuEntry[] {
  const { shown } = menu;
  if (shown.kind === 'stash') return stashEntries(menu);
  if (shown.kind === 'uncommitted') return uncommittedEntries(menu);
  return [...commitEntries(menu), ...refEntries({ ...menu, extras: extrasOf(menu) })];
}

function hiddenBy({ facts }: RefMenu): (entry: MenuEntry) => boolean {
  const saved = facts.preferences['contextMenuActionsVisibility'];
  const visibility = isRecord(saved) ? saved : {};
  return ({ category, id }) => {
    const menu = visibility[category];
    return isRecord(menu) && menu[id] === false;
  };
}

function entriesOf(menu: RowMenu): MenuEntry[] {
  const hidden = hiddenBy(menu);
  const own = [...compareEntries(menu), ...entriesOfRow(menu)].filter((one) => !hidden(one));
  return [...own, entry('commit', 'terminal', 'Open a Terminal for this Repository', menu.does.terminal)];
}

/** Shows a menu and does what is chosen. */
async function offer({ dialogs }: RowAsked['does'], title: string, entries: readonly MenuEntry[]): Promise<void> {
  const choices: Choice[] = entries.map((one, at) => ({ id: String(at), title: plainText(one.title) }));
  const chosen = await dialogs.pick({ title: plainText(title), choices });
  if (chosen !== null) await entries[Number(chosen)]?.run();
}

/** Shows the menu of a row and does what is chosen. */
export async function openRowMenu(menu: RowMenu): Promise<void> {
  const { row, does } = menu;
  await offer(does, [row.shortHash, row.subject].filter(Boolean).join(' · '), entriesOf(menu));
}

/** The menu of a branch or a tag by its name, with what the desktop's menu of that name has. */
export async function openRefMenu(menu: RefMenu, name: string): Promise<void> {
  const hidden = hiddenBy(menu);
  const entries = refEntries({ ...menu, extras: extrasOf(menu) }).filter((one) => !hidden(one));
  await offer(menu.does, name, entries);
}
