// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ContextMeter, useContextUsage } from '@/components/ContextMeter';
import { AwaitingMark } from '@/components/session-extras/AwaitingMark';
import { SessionMarks } from '@/components/session-extras/SessionMarks';
import { dotOf, STATE_WORDS } from '@/components/SessionFacts';
import { TerminalView } from '@/components/TerminalView';
import { cliLabel, relativeTime, sessionTitle, type Session, type ShownState } from '@/sessions/model';
import { launchLabel } from '@/sessions/launches';
import { CARD_HEIGHT } from '@/sessions/overview-layout';
import { useLaunchIndex } from '@/sessions/useLaunchIndex';
import { chrome, colors, spacing } from '@/theme';
import { useSessionPopOut } from '@/windows/SessionPopOut';

type Props = {
  session: Session;
  /** What it is doing; a closed session is idle. */
  state: ShownState;
  /** Whether it has a live process: its terminal is in the card. */
  live: boolean;
  width: number;
  /** Its own height (CARD_HEIGHT) when not said. */
  height?: number;
  /** The terminal shows: the card is on screen and the page is under its limit. */
  attach: boolean;
  folder: string;
  project?: string;
  /** Its last message, in a closed card. */
  preview?: string | null;
  /** The closed sessions of its conversation it stands for. */
  earlier: number;
  onOpen: (session: Session) => void;
  onMaximize: (session: Session) => void;
  onMore: (session: Session) => void;
  onResume?: (session: Session) => void;
  onStop: (session: Session) => void;
};

function CardButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={16} color={colors.textDim} />
    </Pressable>
  );
}

/**
 * One session of the Session Overview page, as on the desktop: its header (state
 * dot, name, project, folder and who launched it, then Maximize, a window of its own, Open in project,
 * Stop while it runs and ⋯), its live terminal, and its state, age and context. A session that is not running is a
 * light card with its last message and Resume.
 */
export const OverviewCard = memo(function OverviewCard({ session, state, live, width, height = CARD_HEIGHT, attach, folder, project, preview, earlier, onOpen, onMaximize, onMore, onResume, onStop }: Props) {
  const context = useContextUsage(session.sessionId);
  const launched = launchLabel(session, useLaunchIndex());
  const title = sessionTitle(session);
  const popOut = useSessionPopOut(session.sessionId);
  const where = [project, folder, session.agentName ? `agent ${session.agentName}` : null, launched].filter(Boolean).join(' · ');
  const dot = state === 'idle' ? { backgroundColor: live ? colors.running : colors.textFaint } : dotOf(state);
  const footer = [STATE_WORDS[state === 'idle' && live ? 'running' : state], cliLabel(session), relativeTime(session.modified || session.created)];
  if (earlier) footer.push(`+ ${earlier} earlier`);
  return (
    <View style={[styles.card, { width, height }, state === 'attention' && styles.attention]} accessibilityLabel={`${title}, ${footer.join(', ')}`}>
      <View style={styles.header}>
        <View style={[styles.dot, dot]} />
        <View style={styles.titles}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {where ? (
            <Text style={styles.where} numberOfLines={1}>
              {where}
            </Text>
          ) : null}
        </View>
        {live ? <CardButton icon="expand-outline" label={`Maximize ${title}`} onPress={() => onMaximize(session)} /> : null}
        {popOut ? <CardButton icon="open-outline" label={`Open ${title} in new window`} onPress={popOut} /> : null}
        <CardButton icon="enter-outline" label={`Open ${title} in its project`} onPress={() => onOpen(session)} />
        {live ? <CardButton icon="stop-circle-outline" label={`Stop ${title}`} onPress={() => onStop(session)} /> : null}
        <CardButton icon="ellipsis-horizontal" label={`More for ${title}`} onPress={() => onMore(session)} />
      </View>
      <View style={styles.body}>
        {live && attach ? (
          <TerminalView sessionId={session.sessionId} cwd={session.projectPath} card />
        ) : live ? (
          <Text style={styles.away}>Scroll to this card to show its terminal.</Text>
        ) : (
          <View style={styles.closed}>
            {preview ? (
              <Text style={styles.preview} numberOfLines={6}>
                {preview}
              </Text>
            ) : (
              <Text style={styles.away}>Closed.</Text>
            )}
            {onResume ? (
              <Pressable onPress={() => onResume(session)} style={({ pressed }) => [styles.resume, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Resume ${title}`}>
                <Text style={styles.resumeText}>Resume</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </View>
      <View style={styles.footer}>
        <Text style={[styles.footerText, state === 'attention' && { color: colors.attention }]} numberOfLines={1}>
          {/* What it awaits is said whole by its mark. */}
          {footer.slice(state === 'awaiting' ? 1 : 0).join(' · ')}
        </Text>
        <AwaitingMark sessionId={session.sessionId} />
        <SessionMarks sessionId={session.sessionId} />
        <ContextMeter usage={context} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, overflow: 'hidden' },
  attention: { borderColor: colors.attention },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingStart: spacing.md, paddingEnd: spacing.xs, backgroundColor: colors.surface },
  dot: { width: 9, height: 9, borderRadius: 5, marginEnd: spacing.xs },
  titles: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 13, fontWeight: '700', lineHeight: 17 },
  where: { color: colors.textFaint, fontSize: 12, lineHeight: 14 },
  button: { width: 30, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.raised },
  body: { flex: 1 },
  away: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.lg },
  closed: { flex: 1, padding: spacing.md, gap: spacing.md },
  preview: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  resume: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: 16, borderWidth: 1, borderColor: colors.accent },
  resumeText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  footer: { height: 26, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: colors.surface },
  footerText: { flex: 1, color: colors.textFaint, fontSize: 12 },
});
