// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

import type { RepoPart, SourceAnswer, SourceName } from '@axiboard/shared/overview/sources';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import { knownAnswers, readKnownSources } from './queries';

// A row of the Overview opened a screen, and there it is not so any more: a pull request or an issue is closed, a run is gone.
// Whoever did it, here or on the service, nothing told the computer. Nothing of the Overview is in view then, so what lists
// the row is read this once, by itself: the answer waits in the store for when the user goes back. A read that is left to
// the return would first show the old row in the list.

interface Row {
  kind: 'pull' | 'issue' | 'run';
  repoPath: string;
  /** The number of a pull request, a merge request or an issue; the id of a run or a pipeline. */
  id: number;
}

/** The numbers an answer lists in a repository; none when it has no answer. */
function idsIn<T>(answer: SourceAnswer<{ parts: RepoPart<T>[] }> | undefined, repoPath: string, idsOf: (item: T) => (number | null)[]): (number | null)[] {
  if (answer?.state !== 'ready') return [];
  return answer.value.parts.filter((part) => part.repoPath === repoPath).flatMap((part) => part.items.flatMap(idsOf));
}

const numberOf = (item: { number: number }) => [item.number];

/** What each source that can list such a row lists of the repository. */
function listsOf({ kind, repoPath }: Row, answers: WidgetInput['sources']): [SourceName, (number | null)[]][] {
  if (kind === 'issue')
    return [
      ['issues', idsIn(answers.issues, repoPath, numberOf)],
      ['myIssues', idsIn(answers.myIssues, repoPath, numberOf)],
    ];
  if (kind === 'run') {
    return [
      ['runs', idsIn(answers.runs, repoPath, (run) => [run.id])],
      ['health', idsIn(answers.health, repoPath, (item) => item.runs.map((run) => run.id))],
      ['deployments', idsIn(answers.deployments, repoPath, (item) => [item.runId])],
    ];
  }
  return [
    ['pulls', idsIn(answers.pulls, repoPath, numberOf)],
    // A merged one is listed there because it is.
    ['mine', idsIn(answers.mine, repoPath, (item) => (item.role === 'merged' ? [] : [item.number]))],
    ['gitlab', idsIn(answers.gitlab, repoPath, numberOf)],
    ['overlaps', idsIn(answers.overlaps, repoPath, (item) => [item.first.number, item.second.number])],
  ];
}

/** Reads the sources of an Overview that still list the row again, once its screen knows that it `isGone`. */
export function useGoneRow(projectId: string, { kind, repoPath, id }: Row, isGone: boolean): void {
  useEffect(() => {
    const answers = isGone ? knownAnswers(projectId) : undefined;
    if (!answers) return;
    const old = listsOf({ kind, repoPath, id }, answers)
      .filter(([, ids]) => ids.includes(id))
      .map(([name]) => name);
    if (old.length) void readKnownSources(projectId, old);
  }, [projectId, kind, repoPath, id, isGone]);
}
