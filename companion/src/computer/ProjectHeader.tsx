// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ProjectMark } from '@/components/projects/ListRows';
import type { FolderChip } from '@/files/model';
import { useHinge } from '@/layout/hinge';
import { useAreaWidth } from '@/layout/size';
import { openNote } from '@/notes/panel';
import type { Project } from '@/projects/model';
import { useCapability } from '@/store/connection';
import { chrome, colors } from '@/theme';
import { projectSnoozed } from '@axiboard/shared/snooze';

/** Under this width the actions are icons alone, or the name would have no room. */
const ROOM_FOR_LABELS = 780;

/**
 * A project's header on a computer, the desktop's: its mark, its name and
 * state, its folders with their branches, and what is done with it most.
 */
export function ProjectHeader({
  project,
  now,
  chips,
  dot,
  onAttach,
  onActions,
}: {
  project: Project;
  now: number;
  chips: readonly FolderChip[];
  /** The colour of what its sessions do; none when nothing runs. */
  dot?: string;
  onAttach: () => void;
  onActions: () => void;
}) {
  // Beside the sidebar there is nowhere to go back to, unless this was opened from another screen.
  const sidebar = !!useHinge();
  const depth = useNavigationState((s: { index: number }) => s.index);
  const labels = useAreaWidth() >= ROOM_FOR_LABELS;
  const canRunTasks = useCapability('start-task');
  const state = project.status === 'done' ? 'Done' : projectSnoozed(project, now) ? 'Snoozed' : 'Active';
  return (
    <View style={styles.header}>
      {!sidebar || depth > 1 ? (
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={20} color={chrome.header.text} />
        </Pressable>
      ) : null}
      <ProjectMark project={project} size={46} />
      <View style={styles.about}>
        <View style={styles.row}>
          <Text style={styles.name} numberOfLines={1} accessibilityRole="header">
            {project.name}
          </Text>
          <Text style={[styles.state, state !== 'Active' && styles.quiet]} numberOfLines={1}>
            {state}
          </Text>
          {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Pressable onPress={onAttach} style={[styles.chip, styles.add]} accessibilityRole="button" accessibilityLabel="Attach a folder">
            <Ionicons name="add" size={13} color={colors.textDim} />
            <Text style={styles.chipText}>folder</Text>
          </Pressable>
          {chips.map((chip) => (
            <View key={chip.path} style={styles.chip} accessible accessibilityLabel={chip.branch ? `${chip.name}, branch ${chip.branch}` : chip.name}>
              <Ionicons name={chip.kind === 'worktree' ? 'git-branch-outline' : 'folder-outline'} size={13} color={colors.textFaint} />
              <Text style={styles.chipText} numberOfLines={1}>
                {chip.name}
                {chip.branch ? (
                  <>
                    {' · '}
                    <Text style={styles.branch}>{chip.branch}</Text>
                  </>
                ) : null}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>
      <HeaderAction
        icon="reader-outline"
        label="Note"
        short={!labels}
        onPress={() => {
          void openNote(project.id);
        }}
      />
      {canRunTasks ? <HeaderAction icon="play-outline" label="Tasks" short={!labels} onPress={() => router.push({ pathname: '/tasks', params: { projectId: project.id } })} /> : null}
      <HeaderAction icon="time-outline" label="Schedules" short={!labels} onPress={() => router.push({ pathname: '/schedules', params: { projectId: project.id } })} />
      <HeaderAction icon="add" label="New session" short={!labels} main onPress={() => router.push({ pathname: '/new', params: { target: `p:${project.id}` } })} />
      <HeaderAction icon="ellipsis-horizontal" a11y="Project actions" onPress={onActions} />
    </View>
  );
}

function HeaderAction({ icon, label, short, a11y, main, onPress }: { icon: keyof typeof Ionicons.glyphMap; label?: string; short?: boolean; a11y?: string; main?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.action, main && styles.main, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={a11y ?? label}>
      <Ionicons name={icon} size={16} color={main ? colors.accent : colors.text} />
      {label && !short ? (
        <Text style={[styles.actionText, main && styles.mainText]} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10, backgroundColor: chrome.header.background },
  back: { width: 32, height: 32, marginLeft: -8, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  about: { flex: 1, minWidth: 0, gap: 7, marginLeft: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flexShrink: 1, color: chrome.header.text, fontSize: 21, fontWeight: '700' },
  state: {
    flexShrink: 0,
    color: colors.running,
    fontSize: 12.5,
    fontWeight: '600',
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(76,175,143,0.4)',
    backgroundColor: 'rgba(76,175,143,0.12)',
  },
  quiet: { color: colors.textDim, borderColor: colors.border, backgroundColor: 'transparent' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 25, maxWidth: 320, paddingHorizontal: 9, borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  add: { borderStyle: 'dashed' },
  chipText: { flexShrink: 1, color: colors.textDim, fontSize: 13 },
  branch: { color: colors.text, fontWeight: '700' },
  action: { height: 35, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(255,255,255,0.03)' },
  actionText: { color: colors.text, fontSize: 14.5, fontWeight: '600' },
  main: { borderColor: 'rgba(128,136,255,0.45)', backgroundColor: 'rgba(128,136,255,0.14)' },
  mainText: { color: colors.accent },
  pressed: { opacity: 0.7 },
});
