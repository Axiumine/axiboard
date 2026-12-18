// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's calls to main: window.api's, each answering { ok, … } or { error }, so a missing
// method, a rejection or no answer is an error in words the view shows, never a throw.
import type { Answer } from './model';

export type IssuesCall = 'getIssues' | 'getIssue' | 'getIssueCandidates' | 'getIssueTemplates' | 'editIssue' | 'renderPullRequestMarkdown';

/** Calls a method of window.api for a repository of a project. */
export async function ask<T extends Answer = Answer>(name: IssuesCall, projectId: string, folder: string, opts: Record<string, unknown>): Promise<T> {
  try {
    return (await window.api[name](projectId, folder, opts) as T | null) || { error: 'No answer from Axiboard.' } as T;
  } catch (err) {
    return { error: (err as Error).message } as T;
  }
}

/** The options of a call that names a remote only when one was chosen. */
export const withRemote = (remote: string | null, opts: Record<string, unknown> = {}): Record<string, unknown> => (remote ? { remote, ...opts } : opts);

/** GitHub's own rendering of a text, for the editors' Preview. */
export const previewer = (projectId: string, folder: string, remote: string | null) =>
  (text: string): Promise<Answer & { html?: string }> => ask('renderPullRequestMarkdown', projectId, folder, withRemote(remote, { text }));
