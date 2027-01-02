// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeaderButton } from '@/components/HeaderButton';
import { InnerLine } from '@/components/page/ComputerLine';
import { homeHref } from '@/needs/home';
import { openNote } from '@/notes/panel';
import { chrome, colors, spacing } from '@/theme';

type Props = {
  project: { id: string; name: string; folders: readonly unknown[] };
  onFolders: () => void;
  /** On the Sessions tab. */
  onNewSession?: (() => void) | undefined;
  /** With a session in sight, the ⋯ is the session's. */
  onSessionActions?: (() => void) | undefined;
  onActions: () => void;
  /** In a panel: it closes that, in place of going back. */
  onClose?: (() => void) | undefined;
};

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace(homeHref);
}

/**
 * A project's header on a phone: back, its name with the folders button (how many are attached, and a sheet with each and
 * its branch), the note, New session and the actions; then the thin line of the computer in use, on every tab of the project.
 */
export function PhoneHeader({ project, onFolders, onNewSession, onSessionActions, onActions, onClose }: Props) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: top }]}>
      <View style={styles.bar}>
        <Pressable onPress={onClose ?? goBack} style={styles.back} accessibilityRole="button" accessibilityLabel={onClose ? 'Close the panel' : 'Back'}>
          <Ionicons name={onClose ? 'close' : 'chevron-back'} size={24} color={chrome.header.text} />
        </Pressable>
        <View style={styles.titles}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {project.name}
          </Text>
          <Pressable onPress={onFolders} hitSlop={8} style={({ pressed }) => [styles.folders, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Folders, ${project.folders.length} attached`}>
            <Ionicons name="folder-outline" size={15} color={colors.textDim} />
            <Text style={styles.count}>{project.folders.length}</Text>
          </Pressable>
        </View>
        <HeaderButton icon="reader-outline" accessibilityLabel="Note" onPress={() => openNote(project.id)} />
        {onNewSession ? <HeaderButton icon="add" accessibilityLabel="New session" onPress={onNewSession} /> : null}
        <HeaderButton icon="ellipsis-horizontal" accessibilityLabel={onSessionActions ? 'More actions' : 'Project actions'} onPress={onSessionActions ?? onActions} />
      </View>
      <InnerLine style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: chrome.header.background },
  bar: { height: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingStart: 6, paddingEnd: spacing.md },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titles: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flexShrink: 1, color: chrome.header.text, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  folders: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, height: 28, paddingHorizontal: spacing.sm, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)' },
  count: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  // Up into the room the bar leaves under the name.
  line: { marginTop: -6, paddingBottom: spacing.xs },
  pressed: { opacity: 0.6 },
});
