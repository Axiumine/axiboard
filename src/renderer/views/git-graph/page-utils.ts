// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// escapeHtml and escapeAttr as the Git Graph's views call them (the page's, ui/utils.ts's, through page-deps.ts, looked
// up when called), and a commit subject as HTML with its issues as links.
import { pageDeps } from './page-deps';
import { issueParts } from '../../../../shared/src/git-forge-links';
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
  return issueParts(subject || '', issueLinking)
    .map(({ text, url }) => (url === undefined ? escapeHtml(text) : `<a class="gg-link" data-gg-kind="link" href="${escapeAttr(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`))
    .join('');
}
