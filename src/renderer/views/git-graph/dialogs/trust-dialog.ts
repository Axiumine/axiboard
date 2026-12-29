// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trust prompt for a repository's own Git Graph settings.
import { escapeHtml } from '../../../ui/utils';
import { type DialogContext, gitGraphOpenDialog } from './dialog-core';
import { trustLines as gitGraphSummarizeTrustFields, type TrustSummary } from '../../../../../shared/src/git-graph-trust';

// --- Trust prompt for a repo-committed .axiboard-git-graph.json ---
//
// Resolves a plain boolean, not an action result: true means the caller
// should now call window.api.trustGitGraphRepoConfig(...,true) (and re-read
// the repo config so the external file's fields take effect); false (Escape,
// "Not Now", or the dialog's own Cancel) leaves the repo untrusted, exactly
// as it already was before this prompt appeared. `summary` previews which
// fields the file would set, so trusting it is an informed decision rather
// than a blind "apply some file I haven't seen" click.

export { gitGraphSummarizeTrustFields };
export type { TrustSummary };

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
