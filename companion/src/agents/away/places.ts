// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The projects work can be started in, as the desktop lists them in its pickers.

import { useProjectTree } from '@/projects/queries';

export function useWorkProjects() {
  const tree = useProjectTree();
  const projects = (tree.data?.projects ?? []).filter((project) => project.status !== 'done').sort((a, b) => a.name.localeCompare(b.name));
  return { projects, read: !!tree.data, error: tree.error };
}
