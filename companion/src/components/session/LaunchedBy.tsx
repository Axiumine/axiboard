// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useOpenSession } from '@/projects/open-session';
import { launcherOf } from '@/sessions/launches';
import { sessionTitle, type Session } from '@/sessions/model';
import { useLaunchIndex } from '@/sessions/useLaunchIndex';
import { colors, spacing } from '@/theme';

/**
 * "Launched by {title}" under a session's header, when another session
 * started it: a tap opens that one (in the project's Session tab inside a
 * project, else on its own screen). Nothing for the others.
 */
export function LaunchedBy({ session }: { session: Session | undefined }) {
  const launches = useLaunchIndex();
  const openSession = useOpenSession();
  const launcher = session ? launcherOf(session, launches) : null;
  if (!launcher) return null;
  const text = `Launched by ${sessionTitle(launcher)}`;
  return (
    <Pressable onPress={() => openSession(launcher.sessionId)} style={({ pressed }) => [styles.launched, pressed && styles.launchedPressed]} accessibilityRole="link" accessibilityLabel={text}>
      <Text style={styles.launchedText} numberOfLines={1}>
        {text}
      </Text>
      <Ionicons name="chevron-forward" size={14} color={colors.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  launched: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: spacing.lg },
  launchedPressed: { backgroundColor: 'rgba(255,255,255,0.05)' },
  launchedText: { flexShrink: 1, color: colors.accent, fontSize: 13, fontWeight: '600' },
});
