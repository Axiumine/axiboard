// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { GitGraphView } from '@/components/git/GitGraphView';

/** The Git Graph of one repository of a project, on its own page: its title and actions sit in the header. With `commit`, that one is open. */
export default function GraphScreen() {
  const { projectId, folder, commit } = useLocalSearchParams<{ projectId: string; folder: string; commit?: string }>();
  const folders = useMemo(() => [folder], [folder]);
  return <GitGraphView projectId={projectId} folders={folders} commit={commit} />;
}
