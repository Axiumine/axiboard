// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets on the project itself: a commit and a pull request in one of its repositories, one of its
// schedules, and the pages of the app that hold all the projects. With more than one repository a menu asks which.
import { baseName } from '../../../../shared/src/overview/paths';
import { fieldsOf, isList, textIn } from '../../../common/unknown-values';
import { showStatsPage } from '../../app/shell/tabs';
import { showContextMenu } from '../../ui/context-menu';
import { alertOnTarget } from '../../ui/overlay-target';
import { gitCommitToast, openCommitDialog } from '../git-changes/commit-dialog';
import { newMrs } from '../gitlab/mrs/wanted-mr';
import { projectWindow } from '../project-page/project-window';
import { call } from '../project-page/shell-page';
import { openNewPullRequest } from '../pull-requests/new-pr-dialog';
import { prApi } from '../pull-requests/pr-api';
import { prSavedRemote } from '../pull-requests/saved-remote';
import { showScheduleDialog } from '../schedules/ScheduleDialog';
import { loadSchedules } from '../schedules/schedules-model';
import { processViewerMain } from '../task-manager/island';
import { Gone, Left, whileHere, type Handlers, type Run } from './action-run';
import { openChanges, showGit } from './git-openers';
import { readSourcesAgain } from './use-sources';

/** A repository to act on: `label` tells it from the others. Without `act` there is nothing to do in it. */
interface Choice {
  label: string;
  act?: () => unknown;
}

/** What is picked in a menu is done after the button of the widget is over with: why it failed is told here. */
async function pick(act: () => unknown): Promise<void> {
  try {
    await act();
  } catch (error) {
    if (!(error instanceof Left)) alertOnTarget(textIn(error));
  }
}

/** Acts on the only repository there is, or on the one picked in a menu; `none` is said when there is none to act on. */
function chooseOne(choices: readonly Choice[], { anchor }: Run, none: string): unknown {
  if (!choices.some(({ act }) => act)) throw new Error(none);
  if (choices.length === 1) return choices.at(0)?.act?.();
  showContextMenu(
    choices.map(({ label, act }) => ({
      label,
      ...(act
        ? {
            onClick: () => {
              void pick(act);
            },
          }
        : { disabled: true }),
    })),
    { anchor },
  );
  return undefined;
}

/** The repositories of an answer, those of a folder when it is named. */
function repositoriesIn(answer: unknown, folder: string | undefined): (Record<string, unknown> & { path: string })[] {
  const { error, repositories } = fieldsOf(answer);
  if (typeof error === 'string' && error) throw new Error(error);
  return (isList(repositories) ? repositories.map(fieldsOf) : []).flatMap((repo) => (typeof repo.path === 'string' && (!folder || repo.path === folder) ? { ...repo, path: repo.path } : []));
}

/** The dialog commits what is staged. With nothing staged yet it is the changes that open, where the files are chosen. */
function commitChoice({ path, branch, changes }: Record<string, unknown> & { path: string }, run: Run): Choice {
  const name = typeof branch === 'string' && branch ? `${baseName(path)} · ${branch}` : baseName(path);
  const files = isList(changes) ? changes.map(fieldsOf) : [];
  if (!files.length) return { label: `${name} (nothing to commit)` };
  if (files.some(({ staged }) => staged === true)) return { label: name, act: () => openCommitDialog({ projectId: run.project.id, repoPath: path }) };
  // Of the one that was picked, also where another window does it: it must not ask again.
  const action = { op: 'open-changes', vcs: 'git', repoPath: path } as const;
  return { label: name, act: () => openChanges(action, { ...run, action }) };
}

async function commit({ repoPath }: { repoPath?: string }, run: Run): Promise<void> {
  const repos = repositoriesIn(await whileHere(run, window.api.getProjectGitInfo(run.project.id)), repoPath).filter(({ git }) => git !== false);
  await chooseOne(
    repos.map((repo) => commitChoice(repo, run)),
    run,
    repos.length ? 'There is nothing to commit.' : 'This project has no Git repository.',
  );
}

/** The dialog of the Pull Requests view, over the Overview. */
function newOnGitHub(path: string, { project: { id } }: Run): void {
  const remote = prSavedRemote(id, path);
  const chosen = remote ? { remote } : {};
  openNewPullRequest({
    repo: baseName(path),
    api: {
      branches: (query) => prApi('getPullRequestBranches', id, path, { ...chosen, query }),
      create: (fields) => prApi('editPullRequest', id, path, { ...chosen, kind: 'create', ...fields }),
    },
    onClosed: () => undefined,
    onCreated: ({ message }) => {
      gitCommitToast(message || 'Pull request created.');
      void readSourcesAgain(id, ['pulls']);
    },
  });
}

/** GitLab's is a page of its view. Another window that has it is given the repository that was picked: it must not ask again. */
function newOnGitLab(repoPath: string, run: Run): Promise<boolean> {
  const { id } = run.project;
  return showGit({ ...run, action: { op: 'new-pull-request', repoPath, service: 'gitlab' } }, 'gitlab-mrs', repoPath, () => {
    newMrs.want(id, repoPath, true);
  });
}

async function newPullRequest({ repoPath, service }: { repoPath?: string; service?: 'gitlab' }, run: Run): Promise<void> {
  if (service && repoPath) {
    await newOnGitLab(repoPath, run);
    return;
  }
  const repos = repositoriesIn(await whileHere(run, window.api.getProjectForges(run.project.id)), repoPath);
  await chooseOne(
    repos.flatMap(({ path, github, gitlab }) => [
      ...(github === true
        ? [
            {
              label: `${baseName(path)} · GitHub`,
              act: () => {
                newOnGitHub(path, run);
              },
            },
          ]
        : []),
      ...(gitlab === true ? [{ label: `${baseName(path)} · GitLab`, act: () => newOnGitLab(path, run) }] : []),
    ]),
    run,
    'No repository of this project is on GitHub or on GitLab.',
  );
}

async function openSchedule({ id }: { id: string }, run: Run): Promise<void> {
  const schedule = (await whileHere(run, loadSchedules())).find((one) => one.id === id);
  if (!schedule) throw new Gone('This schedule is no longer there.');
  showScheduleDialog({ schedule, project: run.project });
}

/** In a tab's own window, which has no other page, they open in the window they have. */
function openPage({ page }: { page: 'stats' | 'task-manager' | 'schedules' }, { project, anchor }: Run): void {
  if (page === 'schedules') call.showProjectScheduleMenu(project, anchor);
  else if (projectWindow()) void window.api.openToolWindow(page);
  else if (page === 'stats') showStatsPage();
  else processViewerMain()?.open();
}

export const PROJECT_OPENERS = {
  commit: commit,
  'new-pull-request': newPullRequest,
  'open-schedule': openSchedule,
  'open-page': openPage,
} satisfies Partial<Handlers>;
