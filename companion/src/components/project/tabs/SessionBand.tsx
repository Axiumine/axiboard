// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one band over a session on a computer: its state, title, CLI and context, what there is to look at, and at the
// right the views and what is done with it.
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useContextUsage } from '@/components/ContextMeter';
import { RunsAs } from '@/components/agents/RunsAs';
import { QualityButtons } from '@/components/agents/quality/QualityBar';
import { LaunchedBy } from '@/components/session/LaunchedBy';
import { STATE_COLORS } from '@/components/SessionFacts';
import { cliLabel, sessionTitle, type Session, type SessionState } from '@/sessions/model';
import { request } from '@/store/connection';
import { rowColors, colors, spacing } from '@/theme';
import { SESSION_WINDOW, useSessionPopOut } from '@/windows/SessionPopOut';
import { contextLevel, contextShare, contextShort, contextText, type ContextLevel } from '@axiboard/shared/context-usage-text';

const LEVEL_COLORS: Record<ContextLevel, string> = { ok: rowColors.textFaint, warn: rowColors.attention, full: rowColors.danger };

/** "Claude · 71k context", the context coloured as it fills. */
function Meta({ session }: { session: Session }) {
  const usage = useContextUsage(session.sessionId);
  const share = usage ? contextShare(usage) : null;
  return (
    <Text style={styles.meta} numberOfLines={1}>
      {session.type === 'terminal' ? 'Terminal' : cliLabel(session)}
      {usage ? (
        <Text style={{ color: LEVEL_COLORS[share === null ? 'ok' : contextLevel(share)] }} accessibilityLabel={contextText(usage)}>
          {` · ${contextShort(usage).replace(' ctx', ' context')}`}
        </Text>
      ) : null}
    </Text>
  );
}

/** What names the session, on the left of the band. `about` says its whole subtitle to a screen reader. */
export function BandTitle({ sessionId, session, state, about }: { sessionId: string; session: Session | undefined; state: SessionState; about: string }) {
  const title = session ? sessionTitle(session) : 'Session';
  const dot = STATE_COLORS[state];
  return (
    <>
      <View style={[styles.dot, { backgroundColor: dot, borderColor: state === 'idle' ? colors.textFaint : dot }]} />
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header" accessibilityLabel={about ? `${title}, ${about}` : title}>
        {title}
      </Text>
      {session ? <Meta session={session} /> : null}
      <View style={styles.chips}>
        {session ? <QualityButtons sessionId={sessionId} small /> : null}
        <RunsAs session={session} />
        <LaunchedBy session={session} />
      </View>
    </>
  );
}

export function BandButton({ icon, label, on = false, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; on?: boolean; onPress: () => void }) {
  const hint: object = { title: label };
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, (pressed || on) && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} {...hint}>
      <Ionicons name={icon} size={17} color={colors.textDim} />
    </Pressable>
  );
}

const askToStopOne = (sessionId: string, title: string) =>
  Alert.alert('Stop this session?', title, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Stop', style: 'destructive', onPress: () => void request('stop-session', [sessionId]).catch((error: Error) => Alert.alert('That did not work', error.message)) },
  ]);

/** At the right of the band, after the views: a window of its own, add to the split, stop the session, its menu. */
export function BandActions({ session, running, onAdd, onMore, children }: { session: Session | undefined; running: boolean; onAdd?: (() => void) | null; onMore?: (() => void) | undefined; children?: ReactNode }) {
  const popOut = useSessionPopOut(session?.sessionId);
  return (
    <View style={styles.actions}>
      {popOut ? <BandButton icon="open-outline" label={SESSION_WINDOW} onPress={popOut} /> : null}
      {onAdd ? <BandButton icon="albums-outline" label="Add to split" onPress={onAdd} /> : null}
      {running && session ? <BandButton icon="stop-circle-outline" label="Stop this session" onPress={() => askToStopOne(session.sessionId, sessionTitle(session))} /> : null}
      {children}
      {onMore ? <BandButton icon="ellipsis-horizontal" label="Session actions" onPress={onMore} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  title: { flexShrink: 1, minWidth: 80, color: colors.text, fontSize: 13, fontWeight: '600' },
  meta: { flexShrink: 0, color: colors.textFaint, fontSize: 12 },
  chips: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, overflow: 'hidden' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  button: { width: 30, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.raised },
});
