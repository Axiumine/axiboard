// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { InfoRow, Section } from '@/components/project/Section';
import { runStateLabel, type TaskRun } from '@/processes/model';
import { useProject } from '@/projects/queries';
import { shortProjectPath } from '@/sessions/model';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

interface Task {
  label: string;
  type?: string;
  detail?: string;
  error?: string | null;
  supported?: boolean;
  run?: TaskRun | null;
}

interface Listing {
  tasks?: Task[];
  error?: string | null;
  hasTaskFile?: boolean;
}

type Method = 'start-task' | 'stop-task' | 'restart-task' | 'stop-all-tasks';

/**
 * The tasks of a project (.vscode/tasks.json of each of its folders), or of
 * one folder that is in no project, as the desktop's task menu lists them:
 * run, stop and restart them, and open the output of one. Read again every
 * 3 s while on screen.
 */
export default function TasksScreen() {
  const { projectId, folder } = useLocalSearchParams<{ projectId?: string; folder?: string }>();
  if (!folder) return <ProjectTasks projectId={projectId ?? ''} />;
  return (
    <ScrollView style={styles.screen}>
      <FolderTasks projectPath={folder} isAlone />
    </ScrollView>
  );
}

function ProjectTasks({ projectId }: { projectId: string }) {
  const { project, isLoading } = useProject(projectId);
  if (!project) {
    return <View style={styles.center}>{isLoading ? <ActivityIndicator color={colors.accent} /> : <Text style={styles.note}>This project is gone.</Text>}</View>;
  }
  const paths = [...new Set([project.root, ...project.folders.map((f) => f.path)])];
  return (
    <ScrollView style={styles.screen}>
      {paths.map((path) => (
        <FolderTasks key={path} projectPath={path} />
      ))}
    </ScrollView>
  );
}

/** `isAlone`: the folder is in no project, which a computer from before refuses. */
function FolderTasks({ projectPath, isAlone = false }: { projectPath: string; isAlone?: boolean }) {
  const online = useConnection((s) => s.status.state === 'online');
  const focused = useIsFocused();
  const [busy, setBusy] = useState(false);
  const listing = useQuery({
    queryKey: ['project-tasks', projectPath],
    queryFn: () => request<Listing & { error?: string | null }>(isAlone ? 'list-folder-tasks' : 'list-project-tasks', [projectPath]),
    enabled: online,
    refetchInterval: focused ? 3000 : false,
    // It polls: no SyncBar for it.
    meta: { quiet: true },
  });
  const tasks = listing.data?.tasks || [];
  const running = tasks.filter((t) => t.run?.running).length;

  const send = async (method: Method, params: unknown[]) => {
    setBusy(true);
    try {
      const result = await request<{ error?: string | null; running?: boolean } | null>(method, params);
      if (result?.error && !result.running) Alert.alert('That did not work', result.error);
    } catch (err: any) {
      Alert.alert('That did not work', err.message);
    } finally {
      setBusy(false);
      listing.refetch();
    }
  };
  const open = (label: string) => router.push({ pathname: '/task-log', params: { projectPath, label } });

  return (
    <Section title={shortProjectPath(projectPath)} action={running ? 'Stop all' : undefined} onAction={() => send('stop-all-tasks', [projectPath])}>
      {listing.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
      {listing.error ? <Text style={styles.error}>{(listing.error as Error).message}</Text> : null}
      {listing.data?.error ? <Text style={styles.error}>{listing.data.error}</Text> : null}
      {listing.data && !listing.data.error && !tasks.length ? <Text style={styles.note}>{listing.data.hasTaskFile ? 'No tasks are configured in .vscode/tasks.json.' : 'Create a .vscode/tasks.json to get started.'}</Text> : null}
      {tasks.map((task) => {
        const unsupported = task.supported === false;
        const run = task.run;
        const state = run ? runStateLabel(run) : '';
        const detail = task.error || task.detail || (task.type === 'compound' ? 'Compound task' : task.type);
        return (
          <View key={task.label} style={styles.row}>
            <View style={styles.flex}>
              <InfoRow title={task.label} meta={[state, detail].filter(Boolean).join(' · ')} dim={unsupported} onPress={run ? () => open(task.label) : undefined} />
            </View>
            {run?.running ? <FactoryButton label="Restart" disabled={busy} onPress={() => send('restart-task', [projectPath, task.label])} /> : null}
            {run?.running ? (
              <FactoryButton label="Stop" disabled={busy} onPress={() => send('stop-task', [projectPath, task.label])} />
            ) : (
              <FactoryButton label={run?.state === 'failed' ? 'Retry' : 'Run'} disabled={busy || unsupported} onPress={() => send(run ? 'restart-task' : 'start-task', [projectPath, task.label])} />
            )}
          </View>
        );
      })}
    </Section>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  note: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.sm },
  error: { color: colors.danger, fontSize: 13, paddingVertical: spacing.sm },
});
