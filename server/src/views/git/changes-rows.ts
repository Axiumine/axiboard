// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Changes list: each repository, then Merge Changes, Staged Changes and Changes with their files, as
// a list or a tree of folders.
import { sideLetter, stagingSections, type Section } from '@axiboard/shared/git-staging';
import { isFolderEntry, treeRows } from '@axiboard/shared/git-tree';
import type { Change, Repository } from '@axiboard/shared/remote/dto-git';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import type { Vcs } from '@axiboard/shared/vcs-id';
import type { ListRow } from '../../ui/list';
import type { Tone } from '../../ui/tone';

export type ChangeRow =
  | { readonly kind: 'repo'; readonly key: string; readonly repo: Repository }
  | { readonly kind: 'note'; readonly key: string; readonly repo: Repository; readonly text: string; readonly tone: Tone }
  | { readonly kind: 'section'; readonly key: string; readonly repo: Repository; readonly section: Section }
  | { readonly kind: 'folder'; readonly key: string; readonly repo: Repository; readonly section: Section; readonly path: string; readonly name: string; readonly depth: number; readonly count: number; readonly collapsed: boolean }
  | { readonly kind: 'file'; readonly key: string; readonly repo: Repository; readonly section: Section; readonly change: Change; readonly name: string; readonly depth: number };

export interface Layout {
  readonly tree: boolean;
  /** The folder rows that are closed, by their key. */
  readonly collapsed: ReadonlySet<string>;
  readonly vcs: Vcs;
}

const statsText = ({ stats }: Repository): string => (stats && (stats.insertions || stats.deletions) ? `+${stats.insertions} −${stats.deletions}` : '');

/** Of a repository that names no branch and has no commit: short, as it stands where a branch does. */
const NO_COMMITS = 'no commits';

/** The branch, or the commit a detached HEAD is at; a new repository may name neither. */
function headText({ detached, head, branch, commits }: Repository): string {
  if (detached) return `detached at ${head?.slice(0, 7) ?? '?'}`;
  return branch || (commits?.length ? '' : NO_COMMITS);
}

/** How the list, and whatever speaks of one repository among several, names it. */
export const repoName = (repo: Repository): string => repo.label ?? shortProjectPath(repo.path);

/** "main ↑1 ↓2", or "main · merge in progress". */
function placeText(repo: Repository): string {
  const sync = [repo.ahead ? `↑${repo.ahead}` : '', repo.behind ? `↓${repo.behind}` : ''].join(' ').trim();
  const doing = repo.operation ? `${repo.operation} in progress` : '';
  return [[headText(repo), sync].filter(Boolean).join(' '), doing].filter(Boolean).join(' · ');
}

/** "+12 −3"; nothing during a merge or a rebase, which says more, and the list has room for one. */
const countsText = (repo: Repository): string => (repo.operation || headText(repo) === NO_COMMITS ? '' : statsText(repo));

/** "main ↑1 ↓2 · +12 −3", or "main · merge in progress". */
export const branchText = (repo: Repository): string => [placeText(repo), countsText(repo)].filter(Boolean).join(' · ');

/** Why a repository has no list, or what to know of the one it has. */
function notesOf(repo: Repository, vcs: Vcs): { text: string; tone: Tone }[] {
  if (repo.error) return [{ text: repo.error, tone: 'danger' }];
  if (!repo.git) return [{ text: `Not a ${vcs === 'hg' ? 'Mercurial' : 'git'} repository`, tone: 'muted' }];
  if (!repo.changes?.length) return [{ text: 'No changes', tone: 'muted' }];
  return repo.untrackedFolded ? [{ text: 'Too many untracked files: each untracked folder is one entry', tone: 'warning' }] : [];
}

function fileRow(repo: Repository, section: Section, change: Change, shown: { name: string; depth: number }): ChangeRow {
  return { kind: 'file', key: `${repo.path}\n${section.key}\n${change.path}`, repo, section, change, ...shown };
}

function sectionRows(repo: Repository, section: Section, layout: Layout): ChangeRow[] {
  const head: ChangeRow = { kind: 'section', key: `${repo.path}\n${section.key}`, repo, section };
  if (!layout.tree) return [head, ...section.changes.map((change) => fileRow(repo, section, change, { name: change.path, depth: 0 }))];
  const prefix = `${repo.path}\n${section.key}\n`;
  const closed = new Set([...layout.collapsed].filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length, -1)));
  const rows = treeRows(section.changes, { collapsed: closed, compact: true }).map((row): ChangeRow => {
    if (row.kind === 'file') return fileRow(repo, section, row.item, { name: row.name, depth: row.depth });
    return { kind: 'folder', key: `${prefix}${row.key}/`, repo, section, path: row.key, name: row.name, depth: row.depth, count: row.count, collapsed: row.collapsed };
  });
  return [head, ...rows];
}

/** A repository that was not read, or has nothing changed, may name no changes at all. */
export const changesOf = (repo: Repository): NonNullable<Repository['changes']> => repo.changes ?? [];

export function changeRows(repos: readonly Repository[], layout: Layout): ChangeRow[] {
  return repos.flatMap((repo) => {
    const notes = notesOf(repo, layout.vcs).map((note, at): ChangeRow => ({ kind: 'note', key: `${repo.path}\nnote${at}`, repo, ...note }));
    const sections = repo.git && !repo.error ? stagingSections(changesOf(repo)) : [];
    return [{ kind: 'repo', key: repo.path, repo } as const, ...notes, ...sections.flatMap((section) => sectionRows(repo, section, layout))];
  });
}

/** The key of the file `direction` files away in the list, around it: where `f` and `shift+f` go from a diff. */
export function fileAway(rows: readonly ChangeRow[], key: string | undefined, direction: 1 | -1): string | undefined {
  const files = rows.filter((row) => row.kind === 'file');
  return files.at((files.findIndex((row) => row.key === key) + direction) % files.length)?.key;
}

const LETTER_TONES: Readonly<Record<string, Tone>> = { M: 'warning', T: 'warning', A: 'ok', U: 'ok', D: 'danger', R: 'accent', C: 'accent', '!': 'danger' };

/** The colour of the letter of a change, which says it by itself too. */
export const toneOfLetter = (letter: string): Tone => LETTER_TONES[letter] ?? 'muted';

function fileListRow(row: Extract<ChangeRow, { kind: 'file' }>): ListRow {
  const letter = sideLetter(row.change, row.section.side);
  const detail = isFolderEntry(row.change.path) ? 'folder' : undefined;
  return { title: row.name, detail, mark: letter, tone: toneOfLetter(letter), indent: 2 + row.depth * 2 };
}

/** Detached in the middle of a rebase, the row has room for what is under way only; the summary says both. */
const rowDetail = (repo: Repository): string => (repo.detached && repo.operation ? `${repo.operation} in progress` : placeText(repo));

/** A repository's row. Its counts are never cut: where the row is narrow the branch gives way to them. */
function repoRow(repo: Repository): ListRow {
  const row = { title: repoName(repo), mark: '▪', tone: 'accent' } as const;
  return repo.git && !repo.error ? { ...row, detail: rowDetail(repo), state: countsText(repo) } : row;
}

/** How a row reads in the list. */
export function listRowOf(row: ChangeRow): ListRow {
  switch (row.kind) {
    case 'repo':
      return repoRow(row.repo);
    case 'note':
      return { title: row.text, tone: row.tone, indent: 2 };
    case 'section':
      return { title: `${row.section.title} (${row.section.changes.length})`, tone: 'info', indent: 1 };
    case 'folder':
      return { title: `${row.name}/`, detail: String(row.count), mark: row.collapsed ? '▸' : '▾', tone: 'muted', indent: 2 + row.depth * 2 };
    default:
      return fileListRow(row);
  }
}
