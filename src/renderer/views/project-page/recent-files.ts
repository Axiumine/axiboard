// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Recent Files on the Overview. The side cards redraw several times while a page loads, so one
// listing is reused for a few seconds (the Files tab's TTL).
import { PICONS } from '../../ui/icons';
import { escapeHtml, formatDate } from '../../ui/utils';
import type { ShellProject } from './shell-state';
import { lexical } from './tabs-page';

export interface RecentFile { relativePath: string; name: string; added: number | string }

export interface RecentEntry {
  at: number;
  files: RecentFile[] | null;
  error: string | null;
  pending?: Promise<RecentEntry>;
}

export const recentFilesByProject = new Map<string, RecentEntry>(); // projectId → { at, files, error, pending }

export function loadRecentFiles(project: ShellProject): Promise<RecentEntry> {
  const entry = recentFilesByProject.get(project.id);
  if (entry?.pending) return entry.pending;
  if (entry && Date.now() - entry.at < lexical.filesListTtlMs()) return Promise.resolve(entry);
  type Listing = { ok?: boolean; files: RecentFile[]; error?: string } | undefined;
  const pending: Promise<RecentEntry> = Promise.resolve()
    .then(() => window.api.listRecentProjectFiles(project.id) as Promise<Listing>)
    .then((result): RecentEntry => ({ at: Date.now(), files: result?.ok ? result.files : [], error: result?.ok ? null : (result?.error || 'Could not list the files.') }))
    .catch((err: Error): RecentEntry => ({ at: Date.now(), files: [], error: err.message }))
    .then(next => { recentFilesByProject.set(project.id, next); return next; });
  recentFilesByProject.set(project.id, { at: 0, files: entry?.files ?? null, error: null, pending });
  return pending;
}

/** The folder part of a file's relative path, for its row. */
export const recentFileDir = (file: RecentFile): string =>
  file.relativePath.slice(0, file.relativePath.length - file.name.length).replace(/[\\/]$/, '');

/** The list as markup, for the callers that want a string (the card draws the same rows with React: RecentFilesList). */
export function recentFilesHtml(project: Pick<ShellProject, 'id'>): string {
  const entry = recentFilesByProject.get(project.id);
  if (!entry || entry.files === null) return '<div class="ws-card-text muted">Looking for files…</div>';
  if (entry.error) return `<div class="ws-card-text muted">${escapeHtml(entry.error)}</div>`;
  if (!entry.files.length) return '<div class="ws-card-text muted">Nothing yet besides the brief. Files you or a session add to the project folder show up here.</div>';
  return entry.files.map(file => {
    const dir = recentFileDir(file);
    return `<button type="button" class="ws-frow ws-recent-file" data-rel="${escapeHtml(file.relativePath)}" title="${escapeHtml(file.relativePath)}">` +
      `<span class="ws-frow-icon">${PICONS.file(13)}</span>` +
      `<span class="ws-recent-file-name">${escapeHtml(file.name)}</span>` +
      (dir ? `<span class="ws-recent-file-dir">${escapeHtml(dir)}</span>` : '') +
      `<span class="ws-flex"></span><span class="ws-card-meta">${escapeHtml(formatDate(new Date(file.added)))}</span>` +
      `</button>`;
  }).join('');
}
