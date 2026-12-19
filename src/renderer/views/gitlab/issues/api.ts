// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab Issues view's calls to main: window.api's, each answering { ok, … } or { error }, so a missing method, a
// rejection or no answer is an error in words the view shows, never a throw.
import { answerOf } from '../../issues/api';
import type { Answer } from './model';

export type IssuesCall = 'getGitlabIssues' | 'getGitlabIssue' | 'getGitlabIssueCandidates' | 'getGitlabIssueTemplates' | 'editGitlabIssue';

/** Calls a method of window.api for a repository of a project. */
export const ask = <T extends Answer = Answer>(name: IssuesCall, projectId: string, folder: string, opts: Record<string, unknown>): Promise<T> =>
  answerOf<T>(() => window.api[name](projectId, folder, opts));
