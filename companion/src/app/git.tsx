// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { GitChanges } from '@/components/git/GitChanges';

/**
 * A project's repositories: branch, what changed (as a list or a tree) and the
 * latest commits. With `folder`, only that repository: the Uncommitted Changes
 * of the Git Graph, full screen.
 */
export default function GitScreen() {
  const { projectId, folder, title } = useLocalSearchParams<{ projectId: string; folder?: string; title?: string }>();
  return <GitChanges projectId={projectId} folder={folder || undefined} title={title} />;
}
