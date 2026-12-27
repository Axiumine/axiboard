// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's calls to main: window.api's, each answering { ok, … } or { error }, so a missing
// method, a rejection or no answer is an error in words the view shows, never a throw.
import type { Answer } from './model';
import { messageIn } from '../../../common/unknown-values';

export type IssuesCall = 'getIssues' | 'getIssue' | 'getIssueCandidates' | 'getIssueTemplates' | 'editIssue' | 'renderPullRequestMarkdown';

/** What a call of window.api answers, or the words of why it did not (no answer, a rejection), never a throw. */
export function answerOf<T extends Answer = Answer>(call: () => Promise<unknown>): Promise<T>;
export async function answerOf(call: () => Promise<unknown>): Promise<unknown> {
  try {
    return (await call()) || { error: 'No answer from Axiboard.' };
  } catch (err) {
    return { error: messageIn(err) };
  }
}

/** Calls a method of window.api for a repository of a project. */
export const ask = <T extends Answer = Answer>(name: IssuesCall, projectId: string, folder: string, opts: Record<string, unknown>): Promise<T> => answerOf<T>(() => window.api[name](projectId, folder, opts));

/** The options of a call that names a remote only when one was chosen. */
export const withRemote = (remote: string | null, opts: Record<string, unknown> = {}): Record<string, unknown> => (remote ? { remote, ...opts } : opts);

/** GitHub's own rendering of a text, for the editors' Preview. */
export const previewer =
  (projectId: string, folder: string, remote: string | null) =>
  (text: string): Promise<Answer & { html?: string }> =>
    ask('renderPullRequestMarkdown', projectId, folder, withRemote(remote, { text }));
