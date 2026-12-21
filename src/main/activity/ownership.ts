// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which project a session is in: the one it was filed under, or the one whose
// folder it runs in. The same rule as the project's list of sessions
// (projects.ts, buildProjectTree), also for a session that is in no list any
// more. Folders are looked up once: an ownership is made for one question, or
// for one pass of the indexing worker, and not kept.
import { isInside, realOrResolved } from '../real-path';

export interface OwnershipDb {
  listProjects(): { id: string; root: string }[];
  getAllMeta(): Map<string, { projectId?: string | null }>;
}

export type OwnerOf = (sessionId: string, folder: string | null | undefined) => string | null;

export function createOwnership(db: OwnershipDb): OwnerOf {
  const roots = db.listProjects().map(({ id, root }) => ({ id, root: realOrResolved(root) }));
  const known = new Set(roots.map(({ id }) => id));
  const filed = db.getAllMeta();
  const byFolder = new Map<string, string | null>();

  function ownerOfFolder(folder: string): string | null {
    const found = byFolder.get(folder);
    if (found !== undefined) return found;
    const real = realOrResolved(folder);
    const owner = roots.find(({ root }) => isInside(real, root))?.id ?? null;
    byFolder.set(folder, owner);
    return owner;
  }

  return (sessionId, folder) => {
    const projectId = filed.get(sessionId)?.projectId;
    if (projectId && known.has(projectId)) return projectId;
    return folder ? ownerOfFolder(folder) : null;
  };
}
