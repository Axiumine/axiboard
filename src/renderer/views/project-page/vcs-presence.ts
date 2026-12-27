// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which version controls each project has: what decides the Git and Mercurial tabs of its page.
//
// Until main has answered, a project is taken for a Git one, as every project was before. The answer is read
// again after a while and when the project's folders change.

/** The answer is read again when the header is drawn after this long. */
export const VCS_STALE_MS = 30_000;

export interface ProjectVcs {
  git: boolean;
  hg: boolean;
}

interface Known extends ProjectVcs {
  /** Whether main has answered; before that nothing is hidden or moved. */
  answered: boolean;
  folders: string;
  readAt: number;
}

interface VcsProject {
  id: string;
  root?: string | null;
  folders?: readonly { path: string }[];
}

const UNKNOWN: ProjectVcs = { git: true, hg: false };
const known = new Map<string, Known>();
const listeners = new Set<() => void>();

export function subscribeVcs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function vcsOf(projectId: string): ProjectVcs {
  return known.get(projectId) ?? UNKNOWN;
}

/**
 * The tab to show of a project for `tab`: the Git or Mercurial one it does not have gives way to the other,
 * and to the Overview when it has neither.
 */
export function tabWithRepo(projectId: string, tab: string): string {
  const entry = known.get(projectId);
  if (!entry?.answered || (tab !== 'git' && tab !== 'hg') || entry[tab]) return tab;
  const other = tab === 'git' ? 'hg' : 'git';
  return entry[other] ? other : 'overview';
}

/** What shows of a project, as one value a component can compare. */
export function vcsKey(projectId: string): string {
  const { git, hg } = vcsOf(projectId);
  return `${String(git)} ${String(hg)}`;
}

/** Forget what is known (tests). */
export function resetVcs(): void {
  known.clear();
}

const foldersOf = (project: VcsProject): string => JSON.stringify([project.root, ...(project.folders ?? []).map((folder) => folder.path)]);

/** Whether what is known of the project is recent, and of the folders it has now. */
const fresh = (last: Known | undefined, folders: string): boolean => last?.folders === folders && Date.now() - last.readAt < VCS_STALE_MS;

/** What main says the project has, or null when it cannot say. */
async function readVcs(projectId: string): Promise<ProjectVcs | null> {
  try {
    const answer = await window.api.getProjectVcs(projectId);
    return answer?.ok ? { git: answer.git === true, hg: answer.hg === true } : null;
  } catch {
    return null;
  }
}

/** Asks main again when what is known is old, or of other folders; `force` asks anyway. */
export async function refreshVcs(project: VcsProject, { force = false }: { force?: boolean } = {}): Promise<void> {
  const folders = foldersOf(project);
  const last = known.get(project.id);
  if (!force && fresh(last, folders)) return;
  const before = vcsKey(project.id);
  // Marked as read at once: a second draw must not ask again while this one waits.
  const { git, hg } = vcsOf(project.id);
  known.set(project.id, { git, hg, answered: last?.answered ?? false, folders, readAt: Date.now() });
  const answer = await readVcs(project.id);
  if (answer) known.set(project.id, { ...answer, answered: true, folders, readAt: Date.now() });
  if (vcsKey(project.id) !== before) for (const listener of [...listeners]) listener();
}
