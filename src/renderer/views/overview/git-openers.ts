// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that open something of a repository, in the Git tab or in Mercurial's: a commit, what is not
// committed, the list of the worktrees to remove.
import { forgeOfGitView, gitViewFor, isGitView } from '../../../../shared/src/git-views';
import type { Action } from '../../../../shared/src/overview/types';
import { hgProjectId, type Vcs } from '../../../../shared/src/vcs-id';
import { fieldsOf } from '../../../common/unknown-values';
import { alertOnTarget } from '../../ui/overlay-target';
import { gitGraphAsk } from '../git-graph/asked';
import { gitGraphState } from '../git-graph/state';
import { gitTabState, projectGitView, setProjectGitView, shownGitRepo } from '../git-workspace/workspace';
import { tabWithRepo } from '../project-page/vcs-presence';
import { wtTabState } from '../worktrees/worktrees-actions';
import { wtActionDialogs, wtActions } from '../worktrees/worktrees-tab';
import { Gone, hereNow, showTab, whileHere, type Handlers, type Run } from './action-run';
import { readSourcesAgain } from './use-sources';

type Of<O extends Action['op']> = Extract<Action, { op: O }>;

interface Place {
  vcs?: Vcs;
  view: string;
  repoPath: string | undefined;
}

/** By this id the views know the project: those of the Mercurial tab are the Git tab's, on a project of its own. */
const idIn = (vcs: Vcs, { project }: Run): string => (vcs === 'hg' ? hgProjectId(project.id) : project.id);

/**
 * The repository for a view of GitHub or GitLab asked for without naming one: the first that has it, or has the other service's
 * in its place. None where the one the tab shows has it, nor for the views of git itself, which every repository has.
 */
async function repositoryWith(view: string, run: Run): Promise<string | undefined> {
  if (!isGitView(view) || !forgeOfGitView(view)) return undefined;
  const { id } = run.project;
  const answer = await whileHere(
    run,
    window.api.getProjectForges(id).catch(() => null),
  );
  const having = (answer?.repositories ?? []).filter((repo) => gitViewFor(view, repo) !== 'history');
  const shown = shownGitRepo(id);
  if (having.some(({ path }) => path === shown)) return undefined;
  return (having.find((repo) => gitViewFor(view, repo) === view) ?? having.at(0))?.path;
}

/** A view of the tab, on one repository when it is named; `want` says what to open in it. False when a window of its own does it. */
export async function showRepositories(run: Run, { vcs = 'git', view, repoPath }: Place, want?: () => void): Promise<boolean> {
  // The page has no such tab then: it would stay as it is, without a word.
  if (tabWithRepo(run.project.id, vcs) !== vcs) throw new Error(`No ${vcs === 'hg' ? 'Mercurial' : 'Git'} repository can be read in this project.`);
  // On a repository without it, the tab would go to History.
  const on = repoPath ?? (await repositoryWith(view, run));
  return showTab(run, vcs, () => {
    setProjectGitView(idIn(vcs, run), view, on);
    want?.();
  });
}

/** A view of the Git tab, on one repository when it is named; `want` is what to open in it. */
export const showGit = (run: Run, view: string, repoPath?: string, want?: () => void): Promise<boolean> => showRepositories(run, { view, repoPath }, want);

/** What was pressed is not there any more, as the view it opened found out: the widget's row is old. */
export const rowIsOld =
  ({ project, sources }: Run) =>
  (): void => {
    void readSourcesAgain(project.id, sources);
  };

function openCommit({ vcs, repoPath, hash: commit }: Of<'open-commit'>, run: Run): Promise<boolean> {
  return showRepositories(run, { vcs, view: 'history', repoPath }, () => {
    gitGraphAsk(gitGraphState(idIn(vcs, run)), {
      pendingFocusHash: commit,
      pendingFocusRepo: repoPath,
      focusTries: 0,
      onFocusMissed: (missed: string) => {
        // The one of another place, asked for since.
        if (missed !== commit) return;
        rowIsOld(run)();
        alertOnTarget('This commit is not in the History as it is shown: another one took its place, or the branches chosen there leave it out.');
      },
    });
  });
}

const NOT_CHANGED = 'File is not currently changed';

/** The panel of what is not committed picks a file by itself where the one asked for is gone: that is found out before. */
export async function openChanges({ vcs, repoPath, file }: Of<'open-changes'>, run: Run): Promise<void> {
  const id = idIn(vcs, run);
  if (file && repoPath !== undefined && !file.path.endsWith('/')) {
    const { error } = fieldsOf(await whileHere(run, window.api.getProjectGitDiff(id, repoPath, file.path, file.side === 'staged' ? 'staged' : 'unstaged')));
    if (error === NOT_CHANGED) throw new Gone('This file has no changes any more.');
  }
  await showRepositories(run, { vcs, view: 'history', repoPath }, () => {
    const history = gitGraphState(id);
    gitGraphAsk(history, { pendingUncommittedRepo: repoPath ?? history.selectedRepo });
    if (!file || repoPath === undefined) return;
    const { selectedFiles, selectionHint } = gitTabState(id);
    selectedFiles.set(repoPath, `${file.side}\0${file.path}`);
    // It may be in another list by now, as one that was staged meanwhile.
    selectionHint.set(repoPath, { side: '', path: file.path, index: 0 });
  });
}

/** The list opens over the view it is of, once that knows its worktrees. */
async function openMerged({ repoPath, mainPath }: Of<'open-merged'>, run: Run): Promise<void> {
  const { project } = run;
  if (!(await showRepositories(run, { view: 'worktrees', repoPath }))) return;
  // They are at that view now, and it can take its time to read them all.
  const isOnTab = hereNow();
  await whileHere({ isHere: () => isOnTab() && projectGitView(project) === 'worktrees' }, wtActions().reload(project, { passive: true }));
  const { repositories } = wtTabState(project.id);
  // Where there are none, the view says why.
  if (!repositories) return;
  const repository = repositories.find(({ mainPath: main }) => main === mainPath);
  if (!repository) throw new Gone('This repository is no longer in the project.');
  void wtActionDialogs().merged(project, repository);
}

export const GIT_OPENERS = {
  'open-commit': openCommit,
  'open-changes': openChanges,
  'open-merged': openMerged,
} satisfies Partial<Handlers>;
