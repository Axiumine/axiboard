// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The details of an annotated tag (dialogs.ts has what every dialog takes).
import { escapeHtml } from '../../../ui/utils';
import { type DialogContext, gitGraphOpenDialog } from './dialog-core';

// --- 5.20 View Details (annotated tag): read-only ---

export interface TagDetails {
  name?: string;
  tagger?: string;
  email?: string;
  date?: string;
  objectHash?: string;
  commitHash?: string;
  message?: string;
}

export function gitGraphShowTagDetailsDialog(params: DialogContext & { tag?: TagDetails }): Promise<null> {
  const tag = params.tag || {};
  return new Promise<null>((resolve) => {
    const bodyHtml = `
      <div class="gg-detail-row"><span class="gg-detail-label">Tag Name</span><span>${escapeHtml(tag.name || '')}</span></div>
      <div class="gg-detail-row"><span class="gg-detail-label">Tagger</span><span>${escapeHtml(tag.tagger || '')}${tag.email ? ` &lt;${escapeHtml(tag.email)}&gt;` : ''}</span></div>
      <div class="gg-detail-row"><span class="gg-detail-label">Date</span><span>${escapeHtml(tag.date || '')}</span></div>
      <div class="gg-detail-row"><span class="gg-detail-label">Object Hash</span><span class="gg-mono">${escapeHtml(tag.objectHash || '')}</span></div>
      <div class="gg-detail-row"><span class="gg-detail-label">Commit Hash</span><span class="gg-mono">${escapeHtml(tag.commitHash || '')}</span></div>
      <div class="gg-detail-message">${escapeHtml(tag.message || '')}</div>
    `;
    const { close } = gitGraphOpenDialog({
      title: `Tag ${tag.name || ''}`,
      bodyHtml,
      primaryLabel: 'Close',
      singleButton: true,
      onCancel: () => resolve(null),
      onSubmit: () => {
        close();
        resolve(null);
      },
    });
  });
}
