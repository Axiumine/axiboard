// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { RepoPart, SourceName } from '@axiboard/shared/overview/sources';
import { softSource } from '@axiboard/shared/overview/view-state';
import type { Run } from './action-run';
import { knownAnswers } from './queries';

// What is opened from the Overview is of the remote its list was read from, whatever is chosen meanwhile, here or on the
// computer: the same number is another pull request in another repository, and the page can close it.

/** The sources that read the repositories on GitHub and on GitLab. */
const LISTS = ['pulls', 'mine', 'gitlab', 'overlaps', 'issues', 'myIssues', 'runs', 'health', 'deployments'] as const satisfies readonly SourceName[];

/** The factory pushes to it, and opens its pull requests there, whichever remote is chosen. */
const FACTORY_REMOTE = 'origin';

type Service = 'github' | 'gitlab';

/** What the widget that was pressed shows, by source. */
function shownIn({ page }: Run) {
  const input = { sources: knownAnswers(page.project.id) ?? {}, now: Date.now() };
  return <N extends SourceName>(name: N) => softSource(input, name);
}

/** The remote a repository of the widget was read from. Undefined on a computer that does not tell it: there each call goes to the one chosen at that moment, as before. */
export function remoteOf(run: Run, service: Service, repoPath: string): string | undefined {
  const read = shownIn(run);
  const parts = LISTS.filter((name) => run.sources.includes(name)).flatMap((name): readonly RepoPart<unknown>[] => read(name)?.parts ?? []);
  return parts.find((part) => part.service === service && part.repoPath === repoPath)?.remote;
}

/** The same for a pull request on GitHub, which may be one of the factory's jobs. */
export function remoteOfPull(run: Run, repoPath: string, number: number): string | undefined {
  const jobs = run.sources.includes('factory') ? (shownIn(run)('factory')?.jobs ?? []) : [];
  return jobs.some((job) => job.folder === repoPath && job.prNumber === number) ? FACTORY_REMOTE : remoteOf(run, 'github', repoPath);
}
