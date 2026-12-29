// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a commit of the History offers: comparing, the Git actions on it and on its branches and tags, an archive, a
// tag's details, its hash.
import { compareLabel } from '@axiboard/shared/git-compare';
import { archiveTargets, rowActions, type ActionContext, type ArchiveTarget, type GraphAction } from '@axiboard/shared/git-graph-actions';
import { plainRow, type RepoRow } from '@axiboard/shared/git-multi-history';
import type { Link } from '../../link/link';
import type { Choice, Dialogs } from '../../ui/contract';
import { attempt, refused } from './failure';

export interface RowMenu {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly id: string;
  readonly row: RepoRow;
  /** The other commit "Compare with" starts from, of the same repository. */
  readonly base: RepoRow | null;
  readonly context: ActionContext;
  readonly act: (action: GraphAction) => void;
  readonly compare: (rows: readonly RepoRow[]) => void;
  readonly tick: () => void;
  readonly copy: (text: string) => void;
}

interface Entry {
  readonly title: string;
  readonly run: () => unknown;
}

async function archive({ link, dialogs, id, row }: RowMenu, target: ArchiveTarget): Promise<void> {
  const format = await dialogs.pick({
    title: `Archive of ${target.suggestedName}`,
    choices: [
      { id: 'zip', title: 'zip' },
      { id: 'tar', title: 'tar' },
    ],
  });
  if (!format) return;
  await attempt(dialogs, 'Create archive', async () => {
    const answer = refused(await link.request('create-git-graph-archive', id, row.folder, { ...target, format: format === 'tar' ? 'tar' : 'zip' }));
    dialogs.notice(`Archive created: ${answer.absPath ?? 'in the Downloads folder of this computer'}`);
  });
}

async function tagDetails({ link, dialogs, id, row }: RowMenu, name: string): Promise<void> {
  await attempt(dialogs, 'Tag details', async () => {
    const { tag } = refused(await link.request('get-git-graph-tag-details', id, row.folder, name));
    const email = tag.email ? ` <${tag.email}>` : '';
    const who = tag.tagger ? `\nTagger: ${tag.tagger}${email}` : '';
    const date = tag.date ? `\nDate: ${new Date(tag.date).toLocaleString('en-GB')}` : '';
    const message = tag.message.trim() ? `\n\n${tag.message.trim()}` : '';
    await dialogs.confirm({ title: `Tag ${name}`, text: `Commit: ${tag.commitHash.slice(0, 10)}${who}${date}${message}`, yes: 'Close' });
  });
}

function compareEntries({ row, base, compare, tick }: RowMenu): Entry[] {
  const other = base && base.hash !== row.hash && base.folder === row.folder ? [{ title: `Compare with ${compareLabel(base)}`, run: () => compare([base, row]) }] : [];
  return [...other, { title: 'Select or unselect for Compare', run: tick }];
}

function extraEntries(menu: RowMenu): Entry[] {
  const { link, row, copy } = menu;
  const commit = plainRow(row);
  const archives = link.has('create-git-graph-archive') && !menu.context.hg ? archiveTargets(commit) : [];
  const tags = link.has('get-git-graph-tag-details') ? (row.refs?.tags ?? []) : [];
  return [
    ...tags.map((name) => ({ title: `Tag ${name}: view details`, run: () => tagDetails(menu, name) })),
    ...archives.map((target) => ({ title: `Create archive of ${target.suggestedName}…`, run: () => archive(menu, target) })),
    ...(row.kind === 'commit' ? [{ title: 'Copy the commit hash', run: () => copy(commit.hash) }] : []),
  ];
}

/** What an action asks says of which commit: "this point" and "here" name none once the menu is gone. */
const naming = (action: GraphAction, name: string): GraphAction => (action.confirm ? { ...action, confirm: `${action.confirm}\n\n${name}` } : action);

/** Shows the menu of a row and does what is chosen. */
export async function openRowMenu(menu: RowMenu): Promise<void> {
  const { dialogs, row, context, act } = menu;
  const name = [row.shortHash, row.subject].filter(Boolean).join(' · ');
  const actions = rowActions(plainRow(row), context).map((action) => ({ title: action.label, run: () => act(naming(action, name)) }));
  const entries = [...compareEntries(menu), ...actions, ...extraEntries(menu)];
  const choices: Choice[] = entries.map((entry, at) => ({ id: String(at), title: entry.title }));
  const chosen = await dialogs.pick({ title: name, choices });
  if (chosen !== null) await entries[Number(chosen)]?.run();
}
