// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory's key of an issue of the GH Issues view, when the factory could take it up from there: the
// factory is on, the issue is one of the repository it reads its issues from (the project's default folder), and no
// job works on it. The Start menu of the issue then offers "Build with the factory" for the key `issue:<number>`.
import { issueKeyOf } from '../../../../shared/src/factory-board-model';
import { useFactoryProject } from './marks';

/** The same, read from the project's factory as a row reads it (one request however many rows). */
export function useIssueFactoryKey(projectId: string, repoPath: string, number: number): string | null {
  return issueKeyOf(useFactoryProject(projectId), repoPath, number);
}
