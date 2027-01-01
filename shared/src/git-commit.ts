// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Committing what is staged, and pulling the checked-out branch: what the computer is told the branch is, the commit
// message drafts, how an answer reads.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { isRecord } from './is-record';
import type { Repository } from './remote/dto-git';

/** The branch shown, as the computer checks it before a commit or a pull: a checkout made meanwhile stops either. 'HEAD' when detached. */
function expectedBranch(repo: Pick<Repository, 'detached' | 'branch'>): string {
  return repo.detached || !repo.branch ? 'HEAD' : repo.branch;
}

/** The longest message commit-project-git-staged takes (the computer's own limit). */
const MAX_MESSAGE = 100_000;

/** Whether this text can be a commit message: something besides blanks, within the limit. */
function canCommitWith(message: string): boolean {
  return message.trim().length > 0 && message.length <= MAX_MESSAGE;
}

// The message being written for each repository, while the app runs: closing the form and opening it again keeps the
// text. Not saved anywhere.
const drafts = new Map<string, string>();

const draftKey = (projectId: string, folder: string): string => `${projectId}\n${folder}`;

function commitDraft(projectId: string, folder: string): string {
  return drafts.get(draftKey(projectId, folder)) ?? '';
}

/** Keep `text` as the draft of this repository; no text at all forgets it. */
function setCommitDraft(projectId: string, folder: string, text: string): void {
  if (text) drafts.set(draftKey(projectId, folder), text);
  else drafts.delete(draftKey(projectId, folder));
}

function clearCommitDraft(projectId: string, folder: string): void {
  drafts.delete(draftKey(projectId, folder));
}

/** What an answer of commit-project-git-staged means. */
type CommitOutcome = { ok: true; hash?: string } | { ok: false; error: string };

function commitOutcome(result: unknown): CommitOutcome {
  const { ok, error, hash } = isRecord(result) ? result : { ok: false, error: '', hash: undefined };
  const said = typeof error === 'string' ? error : '';
  if (!said && ok !== false && (ok === true || typeof hash === 'string')) return { ok: true, ...(typeof hash === 'string' ? { hash } : {}) };
  return { ok: false, error: said || 'Git could not commit' };
}

/** What an answer of pull-project-git-branch means: the error to show, or null when it went through. */
function pullError(result: unknown): string | null {
  if (!isRecord(result)) return 'Git could not pull';
  const { ok, error } = result;
  if (typeof error === 'string' && error) return error;
  return ok === false ? 'Git could not pull' : null;
}

/** What is said of a commit that did not go through: the words of the dialog. */
function commitErrorText(error: unknown): string {
  const sent: unknown = error || 'Git could not commit.';
  const text = String(sent);
  if (/"commitStaged" was cancelled$/.test(text)) return 'The commit was cancelled.';
  if (/"commitStaged" timed out$/.test(text)) return 'The commit took too long and was stopped: a hook may be stuck.';
  return text;
}

/** What is said once a commit is made: its hash, where it went and its subject. */
function commitDoneText(result: { hash?: string | undefined; branch?: string | undefined }, message: unknown): string {
  const subject =
    String(message)
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) || '';
  const short = subject.length > 72 ? `${subject.slice(0, 71)}…` : subject;
  const where = result.branch ? `to ${result.branch}` : '(detached HEAD)';
  return `Committed ${(result.hash || '').slice(0, 8)} ${where}: ${short}`;
}

export type { CommitOutcome };

export { expectedBranch, MAX_MESSAGE, canCommitWith, commitDraft, setCommitDraft, clearCommitDraft, commitOutcome, pullError, commitErrorText, commitDoneText };
