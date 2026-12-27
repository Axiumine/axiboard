// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The workflows of a repository and the addresses of its Actions pages on GitHub: their order and words,
// status badges and links (part of actions-model.ts). No DOM, no Node.
import { GITHUB_PAGES } from './actions-tables';
import { textOf } from './text-of';

// --- Workflows ---

function fileName(path: string | null | undefined): string {
  const parts = textOf(path || '').split('/');
  return parts.at(-1) || '';
}

/** The sidebar's order: the active workflows by name, then the disabled ones. */
function sortWorkflows<T extends { name?: string; state?: string }>(list: T[] | null | undefined): T[] {
  const rank = (w: T) => (textOf(w.state || '').startsWith('disabled') ? 1 : 0);
  return [...(list || [])].sort((a, b) => rank(a) - rank(b) || textOf(a.name || '').localeCompare(textOf(b.name || ''), undefined, { sensitivity: 'base' }));
}

/** "Disabled manually", "Disabled for inactivity", "Disabled in this fork", or '' for an active workflow. */
function workflowStateText(state: string | null | undefined): string {
  if (state === 'disabled_manually') return 'Disabled manually';
  if (state === 'disabled_inactivity') return 'Disabled for inactivity';
  if (state === 'disabled_fork') return 'Disabled in this fork';
  if (state === 'deleted') return 'Deleted';
  return '';
}

/** A workflow's status badge, as "Create status badge" gives it. */
function badgeUrl({ host = 'github.com', owner, repo, file, branch = '', event = '' }: { host?: string; owner: string; repo: string; file: string; branch?: string; event?: string }): string {
  const query: string[] = [];
  if (branch) query.push(`branch=${encodeURIComponent(branch)}`);
  if (event) query.push(`event=${encodeURIComponent(event)}`);
  const search = query.length ? `?${query.join('&')}` : '';
  return `https://${host}/${owner}/${repo}/actions/workflows/${encodeURIComponent(file)}/badge.svg${search}`;
}

function badgeMarkdown({ name, host = 'github.com', owner, repo, file, branch = '', event = '' }: { name?: string; host?: string; owner: string; repo: string; file: string; branch?: string; event?: string }): string {
  const workflowUrl = `https://${host}/${owner}/${repo}/actions/workflows/${encodeURIComponent(file)}`;
  const alt = textOf(name || file).replace(/[[\]]/g, '');
  return `[![${alt}](${badgeUrl({ host, owner, repo, file, branch, event })})](${workflowUrl})`;
}

// --- Addresses ---

/** { runId, jobId, attempt } from a GitHub Actions address (a check's Details, a deployment's log), or null. */
function parseActionsUrl(url: string | null | undefined): { owner: string; repo: string; runId: number; attempt: number | null; jobId: number | null } | null {
  // eslint-disable-next-line security/detect-unsafe-regex -- linear: a literal '/' or a fixed word bounds each repeated part
  const m = /^https:\/\/[^/]+\/([\w.-]+)\/([\w.-]+)\/actions\/runs\/(\d+)(?:\/attempts\/(\d+))?(?:\/job\/(\d+))?/.exec(textOf(url || ''));
  if (!m) return null;
  return { owner: textOf(m[1]), repo: textOf(m[2]), runId: Number(m[3]), attempt: m[4] ? Number(m[4]) : null, jobId: m[5] ? Number(m[5]) : null };
}

function githubPage({ host = 'github.com', owner, repo }: { host?: string; owner: string; repo: string }, page: string): string | null {
  const pages: Partial<typeof GITHUB_PAGES> = GITHUB_PAGES;
  const spec = pages[page];
  return spec ? `https://${host}/${owner}/${repo}/${spec.path}` : null;
}

export { fileName, sortWorkflows, workflowStateText, badgeUrl, badgeMarkdown, parseActionsUrl, githubPage };
