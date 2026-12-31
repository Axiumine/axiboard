// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Under all the sessions: the projects that have none, so that none disappears.
import { StyleSheet, Text, View } from 'react-native';

import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { EMPTY_HEADING } from '@axiboard/shared/one-list';
import { ProjectRow } from './ProjectRow';

type Props = {
  projects: readonly Project[];
  now: number;
  onOpen: (project: Project) => void;
  onActions: (project: Project) => void;
  onNewSession: (projectId: string) => void;
};

export function EmptyProjects({ projects, now, onOpen, onActions, onNewSession }: Props) {
  if (!projects.length) return null;
  return (
    <View>
      <Text style={styles.heading} accessibilityRole="header">
        {EMPTY_HEADING}
      </Text>
      {projects.map((project) => (
        <ProjectRow key={project.id} project={project} open={false} now={now} onToggle={() => onOpen(project)} onOpen={onOpen} onLongPress={onActions} onNewSession={() => onNewSession(project.id)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { color: colors.textDim, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
});
