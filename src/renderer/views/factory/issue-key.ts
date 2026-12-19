// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory's key of an issue of the GitHub tab's Issues view, when the factory could take it up from there: the
// factory is on, the issue is one of the repository it reads its issues from (the project's default folder), and no
// job works on it. The Start menu of the issue then offers "Build with the factory" for the key `issue:<number>`.
import { workItemKey } from '../../../common/factory/work-item';
import { FINAL } from './FactoryMark';
import { useFactoryProject } from './marks';
import type { FactoryProject } from './marks';

/** `issue:<number>`, or null where the factory takes the issue from nowhere or already works on it. */
export function issueFactoryKey(factory: FactoryProject | null, repoPath: string, number: number): string | null {
  if (!factory?.enabled || factory.defaultFolder !== repoPath) return null;
  const key = workItemKey('issue', String(number));
  return factory.jobs.some(job => job.item.key === key && !FINAL.includes(job.stage)) ? null : key;
}

/** The same, read from the project's factory as a row reads it (one request however many rows). */
export function useIssueFactoryKey(projectId: string, repoPath: string, number: number): string | null {
  return issueFactoryKey(useFactoryProject(projectId), repoPath, number);
}
