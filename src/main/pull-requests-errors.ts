// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// gh's words as the view shows them: cleaned, and a failed or thrown run as an error result.

import type { ErrorResult, GhFailureInput, GhLocation } from './pull-requests-types';
import { fieldsOf, messageOf } from '../common/unknown-values';

export const GH_MISSING = 'The GitHub CLI (gh) is needed to list pull requests. Install it with "brew install gh", then sign in with "gh auth login".';

const COLOUR = /^\[[0-9;]*[A-Za-z]/;

function withoutColours(text: string): string {
  const [head = '', ...parts] = text.split('\x1b');
  return parts.reduce((out, part) => out + (COLOUR.test(part) ? part.replace(COLOUR, '') : `\x1b${part}`), head);
}

/** gh's own words, without colours, the ✓/X/! it puts in front, or the GraphQL wrapping of an API error. */
export function cleanGhText(text?: unknown): string {
  const given: unknown = text || '';
  return withoutColours(String(given))
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*(?:[✓✔✗✘!X]|gh:)\s+/u, '')
        // "GraphQL: Head branch was modified. (mergePullRequest)"
        .replace(/^GraphQL:\s*/, '')
        .replace(/\([a-z]+[A-Z][A-Za-z]*\)$/, '')
        .trim(),
    )
    .filter(Boolean)
    .join('\n');
}

/** The sign-in that is missing, naming the host when it is not github.com. */
function signInError(gh: GhLocation | null | undefined, host: string | undefined): ErrorResult {
  const flag = host && host !== 'github.com' ? ` --hostname ${host}` : '';
  // The gh in the app is not on PATH: the command names it in full.
  const error = gh?.source === 'bundled' ? `Sign in to GitHub: in a terminal, run "${gh.path}" auth login${flag}, then try again.` : `Sign in to GitHub with "gh auth login${flag}" in a terminal, then try again.`;
  return { error, code: 'gh-auth' };
}

/** What gh wrote: stderr, and stdout too when the run has no exit code. */
function saidBy(result: GhFailureInput): string {
  const stdout: unknown = result.code ? '' : result.stdout || '';
  return cleanGhText(`${result.stderr || ''}\n${String(stdout)}`);
}

/** An error result for a gh run that failed, in words the view can show as they are. */
export function ghFailure(result: GhFailureInput, target?: { host?: string } | null): ErrorResult {
  const text = saidBy(result);
  if (result.code === 4 || /gh auth login|not logged in|authentication required|HTTP 401|Bad credentials/i.test(text)) {
    return signInError(result.gh, target?.host);
  }
  // --match-head-commit: the branch moved on since the list was read.
  if (/Head branch was modified/i.test(text)) {
    return { error: 'New commits reached the branch since the list was read. Look at them, then merge again.', code: 'gh-failed' };
  }
  if (/Could not resolve to a (Repository|PullRequest)|HTTP 404/i.test(text)) {
    return { error: 'GitHub does not know this repository or pull request, or your account cannot see it.', code: 'not-found' };
  }
  return { error: text || `gh stopped with exit code ${String(result.code)}`, code: 'gh-failed' };
}

/** A thrown error (gh missing, timed out, could not start) as a result. */
export function thrownFailure(err: unknown): ErrorResult {
  const { code, message } = fieldsOf(err);
  if (code === 'gh-missing') return { error: GH_MISSING, code: 'gh-missing' };
  return { error: message ? messageOf(err) : String(err), code: 'gh-failed' };
}
