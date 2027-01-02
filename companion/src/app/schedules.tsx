// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text } from 'react-native';

import { scheduleAgentName } from '@/agents/schedules';
import { sayStarted } from '@/components/project/actions';
import { InfoRow, Section, SectionLink } from '@/components/project/Section';
import { usePullRefresh } from '@/components/PullRefresh';
import { ScheduleCalendar } from '@/components/schedules/ScheduleCalendar';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { scheduleSummary, skippedStarts, type Schedule } from '@/projects/model';
import { usePickedFolders } from '@/projects/picked';
import { act, useProjectTree } from '@/projects/queries';
import { refreshSchedules } from '@/projects/refresh-schedules';
import { shortProjectPath } from '@/sessions/model';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

/**
 * The scheduled tasks of one project (projectId), or all of them, those of no
 * project by folder; and the calendar of the ones that are on.
 */
export default function SchedulesScreen() {
  const { projectId } = useLocalSearchParams<{ projectId?: string }>();
  const online = useConnection((s) => s.status.state === 'online');
  const focused = useIsFocused();
  const canCalendar = useCapability('get-schedule-calendar');
  const tree = useProjectTree();
  const [chosen, setChosen] = useState<Schedule | null>(null);
  const [adding, setAdding] = useState(false);
  // Set while the folder picker is open for a new task.
  const wantsFolder = useRef(false);
  const client = useQueryClient();
  // Read again at each opening: the project's page changes tasks too.
  const list = useQuery({ queryKey: ['schedules'], queryFn: () => request<Schedule[]>('list-schedules'), enabled: online && focused, refetchOnMount: 'always' });
  const projects = tree.data?.projects || [];
  const schedules = (list.data || []).filter((s) => !projectId || s.projectId === projectId);

  const edit = (s: Schedule) => router.push({ pathname: '/schedule', params: s.projectId ? { projectId: s.projectId, id: s.id } : { id: s.id } });
  const add = (id: string) => router.push({ pathname: '/schedule', params: { projectId: id } });
  const run = async (method: 'run-schedule' | 'update-schedule' | 'delete-schedule', params: unknown[], done?: () => void) => {
    try {
      await act(method, params);
      done?.();
      useConnection.getState().refreshLive();
    } catch (err: any) {
      Alert.alert('That did not work', err.message);
    }
    void refreshSchedules(client);
    tree.refetch();
  };
  const pull = usePullRefresh(() => (online ? Promise.all([refreshSchedules(client), tree.refetch()]) : undefined));

  const picked = usePickedFolders((s) => s.paths);
  useEffect(() => {
    if (!wantsFolder.current || !picked.length) return;
    usePickedFolders.getState().pick([]);
    wantsFolder.current = false;
    router.push({ pathname: '/schedule', params: { cwd: picked[0] } });
  }, [picked]);

  const groups = new Map<string, { title: string; schedules: Schedule[] }>();
  for (const s of schedules) {
    const key = s.projectId || s.cwd || '';
    const title = s.projectId ? projects.find((p) => p.id === s.projectId)?.name || 'Project' : shortProjectPath(s.cwd || '');
    const group = groups.get(key) || { title, schedules: [] };
    group.schedules.push(s);
    groups.set(key, group);
  }

  const actions: SheetOption[] = chosen
    ? [
        { label: 'Run now', onPress: () => run('run-schedule', [chosen.id], () => sayStarted(chosen.name)) },
        ...(chosen.skips?.length ? [{ label: 'Skipped starts…', onPress: () => Alert.alert(`“${chosen.name}” did not start`, skippedStarts(chosen).join('\n\n')) }] : []),
        { label: 'Edit…', onPress: () => edit(chosen) },
        { label: chosen.enabled ? 'Pause' : 'Resume', onPress: () => run('update-schedule', [chosen.id, { enabled: !chosen.enabled }]) },
        {
          label: 'Delete…',
          destructive: true,
          onPress: () =>
            Alert.alert(`Delete “${chosen.name}”?`, 'Sessions it already started are kept.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => run('delete-schedule', [chosen.id]) },
            ]),
        },
      ]
    : [];

  const places: SheetOption[] = [
    ...projects.filter((p) => p.status !== 'done').map((p) => ({ label: p.name, onPress: () => add(p.id) })),
    {
      label: 'In a folder, outside a project…',
      onPress: () => {
        usePickedFolders.getState().pick([]);
        wantsFolder.current = true;
        router.push({ pathname: '/folders', params: { pick: '1' } });
      },
    },
  ];

  return (
    <ScrollView style={styles.screen} refreshControl={pull}>
      <Section title="Scheduled tasks" action="New" onAction={() => (projectId ? add(projectId) : setAdding(true))}>
        {list.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
        {list.data && !schedules.length ? <Text style={styles.note}>No scheduled tasks.</Text> : null}
      </Section>
      {[...groups].map(([key, group]) => (
        <Section key={key} title={group.title}>
          {group.schedules.map((s) => (
            <InfoRow key={s.id} title={s.name} meta={[scheduleSummary(s), scheduleAgentName(s), s.lastCheck?.text].filter(Boolean).join(' · ')} dim={!s.enabled} onPress={() => setChosen(s)} />
          ))}
          {!projectId && group.schedules[0].cwd ? <SectionLink label="New task in this folder" onPress={() => router.push({ pathname: '/schedule', params: { cwd: group.schedules[0].cwd as string } })} /> : null}
        </Section>
      ))}
      {canCalendar ? (
        <ScheduleCalendar
          projectId={projectId}
          onOpen={(id) => {
            const s = schedules.find((x) => x.id === id);
            if (s) edit(s);
          }}
        />
      ) : null}
      <Sheet visible={!!chosen} title={chosen?.name || ''} options={actions} onClose={() => setChosen(null)} />
      <Sheet visible={adding} title="New scheduled task in" options={places} onClose={() => setAdding(false)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  note: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.sm },
});
