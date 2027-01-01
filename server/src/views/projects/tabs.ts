// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tabs of a project: in the desktop's order, and only those that fit it. As on the desktop, a project with no
// repository has no Git tabs, one with no repository on GitHub or GitLab has none of theirs, and one that turned its
// activity off has no Activity. What has not been answered yet is taken to fit.
import type { ForgesAnswer } from '@axiboard/shared/remote/dto-issues';
import type { ViewDefinition } from '../../ui/contract';
import { useEvery } from '../../ui/every';
import { useEngineEvent, useLoaded } from '../../ui/hooks';
import type { Link } from '../../link/link';

/** The desktop's tabs in its order; the terminal's other views of a project come after them. */
const ORDER = [
  'overview.main',
  'sessions.project',
  'plan.plan',
  'plan.todos',
  'files.tree',
  'git.changes',
  'git.graph',
  'worktrees.list',
  'github.pulls',
  'github.issues',
  'github.actions',
  'gitlab.mrs',
  'gitlab.issues',
  'gitlab.pipelines',
  'git.settings',
  'merge-queue.queue',
  'factory.main',
  'activity.main',
  'knowledge.graph',
  'files.env',
  'projects.settings',
];

interface TabFacts {
  /** A repository, of Git or of Mercurial. */
  readonly git: boolean;
  readonly github: boolean;
  readonly gitlab: boolean;
  readonly activity: boolean;
}

const NEEDS: ReadonlyMap<string, keyof TabFacts> = new Map([
  ['git.changes', 'git'],
  ['git.graph', 'git'],
  ['git.settings', 'git'],
  ['worktrees.list', 'git'],
  ['github.pulls', 'github'],
  ['github.issues', 'github'],
  ['github.actions', 'github'],
  ['gitlab.mrs', 'gitlab'],
  ['gitlab.issues', 'gitlab'],
  ['gitlab.pipelines', 'gitlab'],
  ['activity.main', 'activity'],
]);

/** What is not a project's keeps its place, before them. */
function rankOf({ id, scope }: ViewDefinition): number {
  if (scope !== 'project') return -1;
  const at = ORDER.indexOf(id);
  return at < 0 ? ORDER.length : at;
}

export const orderedTabs = (views: readonly ViewDefinition[]): ViewDefinition[] => views.toSorted((a, b) => rankOf(a) - rankOf(b));

/** Without those the project has no use for; the one on screen stays. */
export function fittingTabs(tabs: readonly ViewDefinition[], facts: TabFacts, current: string): ViewDefinition[] {
  return tabs.filter((view) => {
    const need = NEEDS.get(view.id);
    return view.id === current || need === undefined || facts[need];
  });
}

async function readRepository(link: Link, projectId: string): Promise<boolean> {
  if (!link.has('get-project-vcs')) return true;
  const { ok, git, hg } = await link.request('get-project-vcs', projectId);
  return !ok || !!git || !!hg;
}

/** While glab has not said which hosts are GitLab's, both are taken to fit. */
async function readForges(link: Link, projectId: string): Promise<{ github: boolean; gitlab: boolean }> {
  const answer: ForgesAnswer = link.has('get-project-forges') ? await link.request('get-project-forges', projectId) : {};
  const { repositories, isAsking } = answer;
  if (!repositories || isAsking) return { github: true, gitlab: true };
  return { github: repositories.some((repo) => repo.github), gitlab: repositories.some((repo) => repo.gitlab) };
}

async function readActivity(link: Link, projectId: string): Promise<boolean> {
  if (!link.has('get-activity-settings')) return true;
  const settings = await link.request('get-activity-settings', projectId);
  return 'error' in settings || (settings.view && settings.index);
}

/** As the desktop: what a repository is, or where it is pushed, may change with no word of it. */
const STALE_MS = 30_000;

/** With no project there is nothing to ask of. */
export function useTabFacts(projectId: string | undefined): TabFacts {
  const id = projectId ?? '';
  const read =
    <T>(of: (link: Link, project: string) => Promise<T>) =>
    (link: Link) =>
      id ? of(link, id) : Promise.resolve(undefined);
  const git = useLoaded(`tabs-git:${id}`, read(readRepository));
  const forges = useLoaded(`tabs-forges:${id}`, read(readForges));
  const activity = useLoaded(`tabs-activity:${id}`, read(readActivity), ['activity-changed']);
  useEvery(STALE_MS, git.reload);
  useEvery(STALE_MS, forges.reload);
  useEngineEvent(({ event, args }) => {
    // The sessions alone writing changes no folder.
    if (event !== 'projects-changed' || args[0] !== 'project') return;
    git.reload();
    forges.reload();
  });
  return { git: git.data ?? true, github: forges.data?.github ?? true, gitlab: forges.data?.gitlab ?? true, activity: activity.data ?? true };
}
