// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Schedule" in the header of an agent's page: a new scheduled task with the agent chosen, in the project picked from a menu.

import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';

import { startProjects, useProjectTree } from '@/agents/actions/data';
import { useCanEditAgents } from '@/agents/queries';
import { Sheet } from '@/components/Sheet';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { whyNotStartable } from '@axiboard/shared/agents-actions-model';
import { ADD_PROJECT_FOR_TASK } from '@axiboard/shared/agents-actions-text';

export function ScheduleAgentButton({ profile }: { profile: AgentProfile }) {
  const offered = useCapability('create-schedule');
  const can = useCanEditAgents();
  const tree = useProjectTree(can && offered);
  const projects = startProjects(tree.projects);
  const [choosing, setChoosing] = useState(false);
  if (!can || !offered) return null;
  const scheduleIn = (projectId: string) => router.push({ pathname: '/schedule', params: { projectId, agent: profile.id } });
  const press = () => {
    const reason = whyNotStartable(profile);
    const [only] = projects;
    if (reason) Alert.alert(reason);
    // Not read yet is not "no project".
    else if (!tree.loaded) Alert.alert(tree.error?.message ?? 'The projects are not read yet. Try again.');
    else if (!only) Alert.alert(ADD_PROJECT_FOR_TASK);
    else if (projects.length === 1) scheduleIn(only.id);
    else setChoosing(true);
  };
  return (
    <>
      <Pressable onPress={press} style={styles.button} accessibilityRole="button">
        <Text style={styles.text}>Schedule</Text>
      </Pressable>
      <Sheet visible={choosing} title="Schedule in" options={projects.map((project) => ({ label: project.name, onPress: () => scheduleIn(project.id) }))} onClose={() => setChoosing(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  text: { color: colors.text, fontSize: 15 },
});
