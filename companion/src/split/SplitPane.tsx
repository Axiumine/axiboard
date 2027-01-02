// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { NotRunningCard } from '@/components/session/NotRunningCard';
import { OfflineNote } from '@/components/session/OfflineNote';
import { PermissionAnswer } from '@/components/session/PermissionAnswer';
import { STATE_COLORS } from '@/components/SessionFacts';
import { TerminalView } from '@/components/TerminalView';
import { canFork, sessionState, sessionSubtitle, sessionTitle, type Session } from '@/sessions/model';
import { onTouch } from '@/shell/touch';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

function HeadButton({ icon, label, on = false, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, (pressed || on) && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} aria-pressed={on || undefined}>
      <Ionicons name={icon} size={15} color={on ? colors.accent : colors.textDim} />
    </Pressable>
  );
}

/** What a pane whose session stopped offers: resume it, with options, or fork it into a pane beside. */
function Stopped({ session, onForked }: { session: Session | undefined; onForked: (id: string) => void }) {
  const refreshLive = useConnection((s) => s.refreshLive);
  const [starting, setStarting] = useState(false);
  if (!session) return null;
  const launch = async (mode: 'resume' | 'fork') => {
    setStarting(true);
    try {
      const result = await request<{ sessionId?: string; error?: string }>('launch-session', [{ mode, sessionId: session.sessionId }]);
      if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
      await refreshLive();
      if (mode === 'fork') onForked(result.sessionId);
    } catch (err) {
      Alert.alert(mode === 'fork' ? 'Could not fork' : 'Could not resume', (err as Error).message);
    } finally {
      setStarting(false);
    }
  };
  return (
    <View style={styles.stopped}>
      <NotRunningCard terminal={session.type === 'terminal'} starting={starting} forkable={canFork(session)} onResume={() => void launch('resume')} onOptions={() => router.push({ pathname: '/new', params: { mode: 'resume', sessionId: session.sessionId } })} onFork={() => void launch('fork')} />
    </View>
  );
}

export type PaneActions = {
  focus: () => void;
  menu: () => void;
  zoom: () => void;
  close: () => void;
  forked: (id: string) => void;
  move: (key: string) => void;
};

/** What waits for an answer in this pane, and why nothing can be written: scrolled in a pane too low for it. */
function Foot({ sessionId, asks }: { sessionId: string; asks: boolean }) {
  return (
    <ScrollView style={styles.foot} keyboardShouldPersistTaps="handled">
      {asks ? <PermissionAnswer sessionId={sessionId} /> : null}
      <OfflineNote />
    </ScrollView>
  );
}

/** One pane: its session's header (state, name, menu, Maximize, Remove from split) over its terminal. */
export function SplitPane({ sessionId, session, focused, zoomed, visible, findOpen, onFindOpen, actions }: { sessionId: string; session: Session | undefined; focused: boolean; zoomed: boolean; visible: boolean; findOpen?: boolean; onFindOpen?: (open: boolean) => void; actions: PaneActions }) {
  const state = sessionState(useConnection((s) => s.live[sessionId]));
  const title = session ? sessionTitle(session) : 'Session';
  // A computer not reached can resume nothing: the pane says so below, in place of the card.
  const cut = useConnection((s) => s.offlineSince !== null);
  return (
    <View style={[styles.pane, focused && styles.focused]} {...onTouch(actions.focus)}>
      <View style={styles.head}>
        <View style={[styles.dot, { backgroundColor: STATE_COLORS[state], borderColor: state === 'idle' ? colors.textFaint : STATE_COLORS[state] }]} />
        <Pressable onPress={actions.focus} style={styles.name} accessibilityRole="button" accessibilityLabel={session ? `${title}, ${sessionSubtitle(session, { state })}` : title} accessibilityState={{ selected: focused }}>
          <Text style={[styles.title, focused && styles.titleOn]} numberOfLines={1}>
            {title}
          </Text>
        </Pressable>
        <HeadButton icon="ellipsis-horizontal" label={`Actions for ${title}`} onPress={actions.menu} />
        <HeadButton icon={zoomed ? 'contract-outline' : 'expand-outline'} label={zoomed ? 'Restore the panes' : 'Maximize'} on={zoomed} onPress={actions.zoom} />
        <HeadButton icon="close" label="Remove from split" onPress={actions.close} />
      </View>
      {state === 'idle' ? (
        <View style={styles.rest}>{cut ? null : <Stopped session={session} onForked={actions.forked} />}</View>
      ) : (
        <TerminalView sessionId={sessionId} cwd={session?.projectPath} visible={visible} focused={focused} onFocused={actions.focus} onPaneKey={actions.move} findOpen={focused && findOpen} onFindOpen={focused ? onFindOpen : undefined} />
      )}
      <Foot sessionId={sessionId} asks={visible && state !== 'idle' && !!session && session.type !== 'terminal'} />
    </View>
  );
}

const styles = StyleSheet.create({
  pane: { flex: 1, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.background },
  focused: { borderColor: colors.accent },
  head: { height: 36, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingStart: spacing.sm, paddingEnd: 2, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  dot: { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5 },
  name: { flex: 1, minWidth: 0, height: '100%', justifyContent: 'center', paddingStart: spacing.xs },
  title: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  titleOn: { color: colors.text },
  button: { width: 30, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.raised },
  stopped: { justifyContent: 'center' },
  rest: { flex: 1, justifyContent: 'center' },
  foot: { flexGrow: 0, flexShrink: 1 },
});
