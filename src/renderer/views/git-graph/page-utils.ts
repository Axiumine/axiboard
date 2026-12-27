// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// escapeHtml and escapeAttr as the Git Graph's views call them (the page's, ui/utils.ts's, through page-deps.ts, looked
// up when called), and a commit subject as HTML with its issues as links.
import { pageDeps } from './page-deps';
import { issueUrlOf } from './view-values';
import type { GgIssueLinking } from './details-parts';

export function escapeHtml(text: unknown): string {
  return pageDeps.escapeHtml(text);
}

export function escapeAttr(text: unknown): string {
  return pageDeps.escapeAttr(text);
}

/**
 * Wraps every substring of `subject` that matches the repo's configured
 * Issue Regex in a clickable link to the built issue URL — the same
 * substitution gitGraphBuildIssueUrl (git-graph-menus.js) does for a whole
 * branch name, just applied in place at each match's own position instead of
 * requiring the whole string to match. Used everywhere a commit subject is
 * shown (the graph row and the Commit Details header), per Issue Linking's
 * own documented scope.
 */
export function gitGraphLinkifySubject(subject: string, issueLinking?: GgIssueLinking | null): string {
  const value = subject || '';
  if (!issueLinking || !issueLinking.regex || !issueLinking.url) return escapeHtml(value);
  let re: RegExp;
  try {
    // eslint-disable-next-line security/detect-non-literal-regexp -- the repository's Issue Regex, set by the user; one that does not compile is caught
    re = new RegExp(issueLinking.regex, 'g');
  } catch {
    return escapeHtml(value);
  }
  let result = '';
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    if (m[0] === '') {
      re.lastIndex += 1;
      continue;
    } // never loop forever on a zero-width match
    const url = issueUrlOf(issueLinking.url, m);
    result += escapeHtml(value.slice(lastIndex, m.index));
    result += `<a class="gg-link" data-gg-kind="link" href="${escapeAttr(url)}" target="_blank" rel="noopener">${escapeHtml(m[0])}</a>`;
    lastIndex = m.index + m[0].length;
  }
  result += escapeHtml(value.slice(lastIndex));
  return result;
}
