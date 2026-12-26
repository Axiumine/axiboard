// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Merge Requests view's calls to main: window.api's, each answering { ok, … } or { error }, so a missing method, a
// rejection or no answer is an error in words the view shows, never a throw.
import type { Answer } from './model';
import { messageIn } from '../../../../common/unknown-values';

export type MrsCall = 'getGitlabMergeRequests' | 'getGitlabMergeRequest' | 'getGitlabMergeRequestCandidates' | 'editGitlabMergeRequest';

/** Calls a method of window.api for a folder of a project. */
export function ask<T extends Answer = Answer>(name: MrsCall, projectId: string, folder: string, opts: Record<string, unknown>): Promise<T>;
export async function ask(name: MrsCall, projectId: string, folder: string, opts: Record<string, unknown>): Promise<object> {
  try {
    return (await window.api[name](projectId, folder, opts)) || { error: 'No answer from Axiboard.' };
  } catch (err) {
    return { error: messageIn(err) };
  }
}
