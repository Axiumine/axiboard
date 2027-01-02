// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { RepoPageButton } from '@/components/project/RepoPageButton';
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
const ROOM_FOR_LABELS = 1150;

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
  onClose,
}: {
  project: Project;
  now: number;
  chips: readonly FolderChip[];
  /** The colour of what its sessions do; none when nothing runs. */
  dot?: string;
  onAttach: () => void;
  onActions: () => void;
  /** In a panel: it closes that, in place of going back. */
  onClose?: (() => void) | undefined;
}) {
  // Beside the sidebar there is nowhere to go back to, unless this was opened from another screen.
  const sidebar = !!useHinge();
  const depth = useNavigationState((s: { index: number }) => s.index);
  const labels = useAreaWidth() >= ROOM_FOR_LABELS;
  const canRunTasks = useCapability('start-task');
  const state = project.status === 'done' ? 'Done' : projectSnoozed(project, now) ? 'Snoozed' : 'Active';
  return (
    <View style={styles.header}>
      {onClose || !sidebar || depth > 1 ? (
        <Pressable onPress={onClose ?? (() => router.back())} style={styles.back} accessibilityRole="button" accessibilityLabel={onClose ? 'Close the panel' : 'Back'}>
          <Ionicons name={onClose ? 'close' : 'arrow-back'} size={20} color={chrome.header.text} />
        </Pressable>
      ) : null}
      {/* One row. The folders that do not fit go to a second line, and so do the actions in a narrow window: nothing is cut. */}
      <View style={styles.about}>
        <ProjectMark project={project} size={28} />
        <Text style={styles.name} numberOfLines={1} accessibilityRole="header">
          {project.name}
        </Text>
        <Text style={[styles.state, state !== 'Active' && styles.quiet]} numberOfLines={1}>
          {state}
        </Text>
        {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
        <Folders chips={chips} onAttach={onAttach} />
      </View>
      <View style={styles.actions}>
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
    </View>
  );
}

/** The attached folders, each with its branch and its repository's page, and the button that attaches another. */
function Folders({ chips, onAttach }: { chips: readonly FolderChip[]; onAttach: () => void }) {
  return (
    <View style={styles.folders}>
      {chips.map((chip) => (
        <View key={chip.path} style={styles.folder}>
          <View style={styles.folderAbout} accessible accessibilityLabel={chip.branch ? `${chip.name}, branch ${chip.branch}` : chip.name}>
            <Ionicons name={chip.kind === 'worktree' ? 'git-branch-outline' : 'folder-outline'} size={14} color={colors.textDim} />
            <Text style={styles.folderName} numberOfLines={1}>
              {chip.name}
            </Text>
            {chip.branch ? (
              <>
                <Ionicons name="git-branch-outline" size={12} color={colors.textFaint} />
                <Text style={styles.branch} numberOfLines={1}>
                  {chip.branch}
                </Text>
              </>
            ) : null}
          </View>
          <RepoPageButton path={chip.path} name={chip.name} />
        </View>
      ))}
      <Pressable onPress={onAttach} style={({ pressed }) => [styles.attach, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Attach a folder">
        <Ionicons name="add" size={16} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

function HeaderAction({ icon, label, short, a11y, main, onPress }: { icon: keyof typeof Ionicons.glyphMap; label?: string; short?: boolean; a11y?: string; main?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.action, main && styles.main, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={a11y ?? label}>
      <Ionicons name={icon} size={16} color={main ? chrome.button.text : colors.text} />
      {label && !short ? (
        <Text style={[styles.actionText, main && styles.mainText]} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

const styles = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: chrome.header.background },
  back: { width: 28, height: 28, marginLeft: -6, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  about: { flexGrow: 1, flexShrink: 1, flexBasis: 380, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flexShrink: 1, color: chrome.header.text, fontSize: 17, fontWeight: '700' },
  state: { flexShrink: 0, color: colors.running, fontSize: 13, fontWeight: '600' },
  quiet: { color: colors.textDim },
  dot: { width: 8, height: 8, borderRadius: 4 },
  folders: { flex: 1, minWidth: 120, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, rowGap: 2, marginLeft: 6 },
  folder: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 24, maxWidth: '100%' },
  folderAbout: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  folderName: { flexShrink: 1, color: colors.textDim, fontSize: 13, fontFamily: mono },
  branch: { flexShrink: 1, color: colors.textFaint, fontSize: 13, fontFamily: mono },
  attach: { width: 28, height: 28, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' },
  action: { height: 30, minWidth: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8, borderRadius: 6 },
  actionText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  main: { paddingHorizontal: 12, backgroundColor: colors.accent },
  mainText: { color: chrome.button.text },
  pressed: { opacity: 0.7 },
});
