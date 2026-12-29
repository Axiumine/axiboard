// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the rows of the Changes list do: stage, unstage, discard and ignore, asking first what loses something, in the
// words the phone app uses.
import { discardFailures, ignoredFolders, pathBatches } from '@axiboard/shared/git-answers';
import { discardPlan, ignoreFolderQuestion, leftNote, untrackQuestion, type ChangeTarget, type Question } from '@axiboard/shared/git-change-actions';
import { sectionChangesIn } from '@axiboard/shared/git-change-menu';
import { pathsToStage, sectionPaths, stageOutcome } from '@axiboard/shared/git-staging';
import type { Vcs } from '@axiboard/shared/vcs-id';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import type { ChangeRow } from './changes-rows';
import { attempt } from './failure';

export interface Ops {
  readonly link: Link;
  readonly dialogs: Dialogs;
  /** The project's id, scoped to Mercurial when its views are on it. */
  readonly id: string;
  readonly vcs: Vcs;
  /** Reads the changes again. */
  readonly reload: () => void;
}

type FileOrFolder = Extract<ChangeRow, { kind: 'file' | 'folder' }>;

/** The file or folder a row stands for. */
export const targetOf = (row: FileOrFolder): ChangeTarget => (row.kind === 'file' ? { path: row.change.path, dir: false } : { path: row.path, dir: true });

/** What staging a row sends: null is every change of the repository. */
export function pathsOf(row: ChangeRow): { paths: string[] | null; stage: boolean } | null {
  if (row.kind === 'note') return null;
  if (row.kind === 'repo') return { paths: null, stage: true };
  const { section } = row;
  if (row.kind === 'section') return { paths: sectionPaths(section, row.repo.changes ?? []), stage: section.stage };
  const changes = row.kind === 'file' ? [row.change] : sectionChangesIn(section, targetOf(row));
  return { paths: pathsToStage(changes, section.stage), stage: section.stage };
}

export async function stageFiles(ops: Ops, folder: string, { paths, stage }: { paths: string[] | null; stage: boolean }): Promise<void> {
  await attempt(ops.dialogs, stage ? 'Could not stage' : 'Could not unstage', async () => {
    for (const batch of pathBatches(paths)) {
      const outcome = stageOutcome(await ops.link.request('stage-project-git-files', ops.id, folder, batch as unknown as string, stage));
      if (!outcome.ok) throw new Error(outcome.error);
    }
  });
  ops.reload();
}

const asked = (question: Question): { title: string; text: string; yes: string; danger: true } => ({ title: question.title, text: question.detail, yes: question.confirm, danger: true });

/** Discards the "Changes" side of a file or folder (no target: all of them), after asking. */
export async function discard(ops: Ops, repo: ChangeRow['repo'], target: ChangeTarget | null): Promise<void> {
  const plan = discardPlan(repo.changes, target, repo.untrackedFolded, { vcs: ops.vcs });
  if (!plan || !(await ops.dialogs.confirm(asked(plan.question)))) return;
  await attempt(ops.dialogs, 'Could not discard', async () => {
    const told: string[] = [];
    for (const batch of pathBatches(plan.paths)) {
      const result = await ops.link.request('discard-project-git-files', ops.id, repo.path, batch as unknown as string);
      told.push(...discardFailures(result).map((item) => `${item.path}: ${item.error}`));
    }
    if (plan.left) told.push(leftNote(plan.left));
    if (told.length) ops.dialogs.notice(told.join('\n'), 'error');
  });
  ops.reload();
}

/** One call of the ignore; answers the whole folders to ask about, after which it is called again with them. */
async function ignoreOnce(ops: Ops, folder: string, asks: { path: string; untrack: boolean; folders?: string[] }): Promise<void> {
  const extra: [string[]?] = asks.folders ? [asks.folders] : [];
  const folders = ignoredFolders(await ops.link.request('ignore-project-git-paths', ops.id, folder, [asks.path], asks.untrack, ...extra));
  if (!folders.length || !(await ops.dialogs.confirm(asked(ignoreFolderQuestion(folders))))) return;
  await ignoreOnce(ops, folder, { ...asks, folders: folders.map((item) => item.path) });
}

/** Adds a file or folder to .gitignore (.hgignore); taking it out of version control too asks first. */
export async function ignore(ops: Ops, row: FileOrFolder, untrack: boolean): Promise<void> {
  const target = targetOf(row);
  const name = target.path.split('/').pop() || target.path;
  if (untrack && !(await ops.dialogs.confirm(asked(untrackQuestion(name, target.dir, ops.vcs))))) return;
  await attempt(ops.dialogs, `Could not add to ${ops.vcs === 'hg' ? '.hgignore' : '.gitignore'}`, () => ignoreOnce(ops, row.repo.path, { path: target.path, untrack }));
  ops.reload();
}
