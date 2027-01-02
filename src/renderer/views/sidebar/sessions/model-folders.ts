// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of the Sessions tab before their rows are made: their order, and which are worktrees of another.
import type { OrderEntry, SidebarFolder } from '../types';

/** A Claude worktree folder: <repo>/.claude/worktrees/<name>. */
export const WORKTREE_PATTERN = /^(.+?)\/\.claude\/worktrees\/([^/]+)\/?$/;

export interface Worktree {
  project: SidebarFolder;
  name: string;
}

/** The folders in the order saved, which is the source of truth unless they are sorted again. */
export function inSavedOrder<F extends SidebarFolder>(projects: F[], saved: OrderEntry[], resort: boolean | undefined): F[] {
  // As they came: data order for resort, preserved order otherwise.
  if (resort || saved.length === 0) return projects;
  const orderIndex = new Map(saved.map((e, i) => [e.projectPath, i]));
  return [...projects].sort((a, b) => {
    const aPos = orderIndex.get(a.projectPath);
    const bPos = orderIndex.get(b.projectPath);
    if (aPos !== undefined && bPos !== undefined) return aPos - bPos;
    if (aPos === undefined && bPos !== undefined) return -1;
    if (aPos !== undefined && bPos === undefined) return 1;
    return 0;
  });
}

/** The worktree folders, by the path of the folder they are nested under. */
export function worktreesByParent(projects: SidebarFolder[]): { worktreeMap: Map<string, Worktree[]>; worktreeSet: Set<string> } {
  const worktreeMap = new Map<string, Worktree[]>();
  const worktreeSet = new Set<string>();
  for (const project of projects) {
    const match = WORKTREE_PATTERN.exec(project.projectPath);
    if (match) {
      const [parentPath, name] = [String(match.at(1)), String(match.at(2))]; // the pattern's two groups
      let list = worktreeMap.get(parentPath);
      if (!list) {
        list = [];
        worktreeMap.set(parentPath, list);
      }
      list.push({ project, name });
      worktreeSet.add(project.projectPath);
    }
  }
  return { worktreeMap, worktreeSet };
}
