// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';

import { ProjectPage, useProjectRuns } from '@/components/project/ProjectPage';
import { useProjectTab } from '@/components/project/useProjectTab';
import { useProject } from '@/projects/queries';

/** A project's screen: its page, with the tab and the session of its address. */
export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { project } = useProject(id);
  const nav = useProjectTab(id, useProjectRuns(project));
  return (
    <>
      {/* The page has a header of its own. */}
      {project ? <Stack.Screen options={{ title: project.name, headerShown: false }} /> : null}
      <ProjectPage id={id} nav={nav} />
    </>
  );
}
