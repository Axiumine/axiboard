// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session started on a GitLab issue is about: the first message and the name it is filed under.
import { gitlabIssuePrompt, issueKey } from '@axiboard/shared/forge-prompts';
import type { StartItem } from '../forges/start-session';

export interface GitlabPlace {
  readonly host: string;
  /** group/subgroup/project */
  readonly path: string;
}

/** The project an answer was read from; null when it does not say. */
export function gitlabProject({ host, nameWithOwner }: { host?: string | undefined; nameWithOwner?: string | undefined }): GitlabPlace | null {
  return host && nameWithOwner ? { host, path: nameWithOwner } : null;
}

export function gitlabStart(project: GitlabPlace | null, issue: { number: number; title: string; url: string }, folder: string): StartItem | null {
  return project && { kind: 'gitlab-issues', itemText: issueKey(project.path, issue.number), prompt: gitlabIssuePrompt(project, issue, folder) };
}
