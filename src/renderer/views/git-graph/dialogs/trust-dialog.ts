// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trust prompt for a repository's own Git Graph settings.
import { escapeHtml } from '../../../ui/utils';
import { type DialogContext, gitGraphOpenDialog } from './dialog-core';

// --- Trust prompt for a repo-committed .axiboard-git-graph.json ---
//
// Resolves a plain boolean, not an action result: true means the caller
// should now call window.api.trustGitGraphRepoConfig(...,true) (and re-read
// the repo config so the external file's fields take effect); false (Escape,
// "Not Now", or the dialog's own Cancel) leaves the repo untrusted, exactly
// as it already was before this prompt appeared. `summary` previews which
// fields the file would set, so trusting it is an informed decision rather
// than a blind "apply some file I haven't seen" click.

export interface TrustSummary {
  customDisplayName?: string;
  issueLinking?: { regex?: string | null; url?: string | null } | null;
  pullRequestProvider?: { name?: string; kind?: string } | null;
}

function issueLinkingLine(linking: TrustSummary['issueLinking']): string[] {
  if (!linking || !(linking.regex || linking.url)) return [];
  return [`Issue Linking: ${linking.regex || '(no regex)'} → ${linking.url || '(no URL)'}`];
}

export function gitGraphSummarizeTrustFields(summary?: TrustSummary | null): string[] {
  const fields = summary || {};
  const lines: string[] = [];
  if (fields.customDisplayName) lines.push(`Display name: ${fields.customDisplayName}`);
  lines.push(...issueLinkingLine(fields.issueLinking));
  if (fields.pullRequestProvider) {
    lines.push(`Pull Request provider: ${fields.pullRequestProvider.name || fields.pullRequestProvider.kind || '(unnamed)'}`);
  }
  return lines;
}

export function gitGraphShowTrustRepoConfigDialog(ctx: DialogContext, summary?: TrustSummary | null): Promise<boolean> {
  const lines = gitGraphSummarizeTrustFields(summary);
  const items = lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
  return new Promise<boolean>((resolve) => {
    const bodyHtml = `
      <p class="gg-dialog-warning">This repository defines custom Git Graph settings, committed at its root. Apply them?</p>
      ${lines.length ? '<ul class="gg-trust-summary">' + items + '</ul>' : ''}
    `;
    const { close } = gitGraphOpenDialog({
      title: 'Repository-Defined Settings',
      bodyHtml,
      primaryLabel: 'Trust and Apply',
      cancelLabel: 'Not Now',
      onCancel: () => resolve(false),
      onSubmit: () => {
        close();
        resolve(true);
      },
    });
  });
}
