// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { ContextMeter, useContextUsage } from '@/components/ContextMeter';
import { useAwaitingWords } from '@/components/session-extras/AwaitingMark';
import { SessionFacts, STATE_WORDS } from '@/components/SessionFacts';
import { SessionMarks } from '@/components/session-extras/SessionMarks';
import type { TrackTag } from '@/projects/track-tags';
import { memoryFigure } from '@/processes/session-memory';
import { cliLabel, relativeTime, sessionTitle, type Session, type ShownState } from '@/sessions/model';
import { refreshSessionLists } from '@/sessions/refresh';
import { stopsFromRow } from '@/sessions/stop';
import { contextText } from '@axiboard/shared/context-usage-text';
import { formatBytes } from '@axiboard/shared/usage-chart';
import { starTintColor } from '@axiboard/shared/star-tints';
import { paint } from '@/app-theme/active';
import { request, useConnection } from '@/store/connection';
import { ReorderHandle } from './reorder/Reorder';
import { LeaveOutButton } from './SearchStopBar';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, rowColors as colors, spacing } from '@/theme';

// The desktop's colours for what a session uses (.session-ram): grey, amber from 1 GB, red from 2 GB.
const RAM_COLORS = { low: '#7a7a90', mid: '#f0a050', high: '#e05070' } as const;

/** What a live session uses, at the right of a row's second line; nothing when it runs nothing. */
export function RamText({ bytes }: { bytes?: number }) {
  const figure = memoryFigure(bytes);
  if (!figure) return null;
  const text = formatBytes(figure.bytes);
  return (
    <Text style={[styles.ram, { color: RAM_COLORS[figure.level] }, figure.level === 'high' && styles.ramHigh]} accessibilityLabel={`uses ${text}`}>
      {text}
    </Text>
  );
}

/** The star at the right of a row's title, as on the desktop: outlined, or in the session's own colour when pinned; a tap pins or unpins. */
export function StarButton({ session }: { session: Session }) {
  const toggle = async () => {
    try {
      const result: any = await request('toggle-star', [session.sessionId]);
      if (result && typeof result === 'object' && result.error) throw new Error(result.error);
    } catch (err: any) {
      Alert.alert('That did not work', err?.message || String(err));
    } finally {
      refreshSessionLists();
    }
  };
  return (
    <Pressable onPress={toggle} hitSlop={10} style={styles.starButton} accessibilityRole="button" accessibilityLabel={session.starred ? 'Unpin' : 'Pin'} accessibilityState={{ selected: !!session.starred }}>
      <Text style={[styles.star, { color: session.starred ? paint(starTintColor(session.starTint, session.sessionId)) : colors.textFaint }]}>{session.starred ? '★' : '☆'}</Text>
    </Pressable>
  );
}

/** Stop on the row of a terminal that runs, as on the desktop: it has no Archive, and this asks first. Nothing for any other row. */
export function StopButton({ session }: { session: Session }) {
  const stops = useConnection((s) => stopsFromRow(session, s.live[session.sessionId]));
  if (!stops) return null;
  const stop = async () => {
    try {
      await request('stop-session', [session.sessionId]);
    } catch (err: any) {
      Alert.alert('Could not stop it', err?.message || String(err));
    } finally {
      void useConnection.getState().refreshLive();
      refreshSessionLists();
    }
  };
  const ask = () =>
    Alert.alert('Stop this terminal?', `“${sessionTitle(session)}” ends, with everything that runs in it.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: () => {
          void stop();
        },
      },
    ]);
  return (
    <Pressable onPress={ask} hitSlop={10} style={({ pressed }) => [styles.stopButton, pressed && styles.stopPressed]} accessibilityRole="button" accessibilityLabel={`Stop ${sessionTitle(session)}`}>
      <Ionicons name="stop" size={14} color={colors.danger} />
    </Pressable>
  );
}

type Props = {
  session: Session;
  state: ShownState;
  onPress: (session: Session) => void;
  onLongPress: (session: Session) => void;
  inset?: boolean;
  /** While searching: the X that leaves this row out of this search. */
  onLeaveOut?: (session: Session) => void;
  /** The folder it runs in, short ("Code/axiboard"), in a list that has no folder headers: after the state, or on the last line where the project is named. */
  folder?: string;
  /** The name of the project it belongs to: first on the second line. */
  project?: string;
  /** The tag of its track. */
  track?: TrackTag;
  /** What the live session uses, in bytes: at the right of the last line. */
  ram?: number;
  /** The drag handle of a pinned one, inside a ReorderItem. */
  handle?: boolean;
  /** The launch index (launches.ts): who started it, and how many it started. */
  launches?: ReadonlyMap<string, Session>;
  /** The list names the agent over its rows. */
  hidesAgent?: boolean;
  /** Its last message, under a closed one. */
  preview?: string | null;
  /** The closed sessions of its conversation it stands for, and whether they are listed under it. */
  earlier?: number;
  earlierOpen?: boolean;
  onToggleEarlier?: (session: Session) => void;
  onResume?: (session: Session) => void;
};

/** What a screen reader says of a row after its title. */
function rowWords({ session, state, project, folder, track }: Pick<Props, 'session' | 'state' | 'project' | 'folder' | 'track'>, awaited: string | null, context: string | null): string {
  return [awaited ?? STATE_WORDS[state], project ? `project ${project}` : null, folder, track ? `track ${track.name}` : null, session.agentName ? `agent ${session.agentName}` : null, ...figuresOf(session), context, session.starred ? 'pinned' : null].filter(Boolean).join(', ');
}

/** The CLI, when it last moved, how many messages. */
export function figuresOf(session: Session): string[] {
  const figures = [cliLabel(session), relativeTime(session.modified || session.created)];
  return session.messageCount ? [...figures, `${session.messageCount} msgs`] : figures;
}

/**
 * One session, on three lines as in the desktop's sidebar: its title and star;
 * what it is doing, its project, its track, its agent and who started it; its
 * CLI, age, size and marks, its folder, and what it uses at the right. A
 * closed one may have a fourth, with its last message and Resume.
 */
export const SessionRow = memo(function SessionRow({ session, state, onPress, onLongPress, inset, onLeaveOut, folder, project, track, ram, handle, launches, hidesAgent, preview, earlier, earlierOpen, onToggleEarlier, onResume }: Props) {
  const context = useContextUsage(session.sessionId);
  const awaited = useAwaitingWords(session.sessionId);
  const place = folder ? (
    <Text style={styles.folder} numberOfLines={1}>
      {folder}
    </Text>
  ) : null;
  return (
    <Pressable
      onPress={() => onPress(session)}
      onLongPress={() => onLongPress(session)}
      style={({ pressed }) => [styles.row, inset && styles.inset, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${sessionTitle(session)}, ${rowWords({ session, state, project, folder, track }, awaited, context ? contextText(context) : null)}`}
    >
      <View style={styles.text}>
        <View style={styles.line}>
          <Text style={[styles.title, state === 'unread' && styles.unread]} numberOfLines={1}>
            {sessionTitle(session)}
          </Text>
          {onLeaveOut ? <LeaveOutButton label={sessionTitle(session)} onPress={() => onLeaveOut(session)} /> : null}
          <StarButton session={session} />
        </View>
        <SessionFacts session={session} state={state} track={track} launches={launches} hidesAgent={hidesAgent}>
          {project ? (
            <Text style={styles.project} numberOfLines={1}>
              {project}
            </Text>
          ) : (
            place
          )}
        </SessionFacts>
        <View style={styles.line}>
          <Text style={styles.meta} numberOfLines={1}>
            {figuresOf(session).join(' · ')}
          </Text>
          <ContextMeter usage={context} />
          <SessionMarks sessionId={session.sessionId} />
          <View style={styles.fill}>{project ? place : null}</View>
          <RamText bytes={ram} />
        </View>
        {preview || earlier || onResume ? <LastLine {...{ session, preview, earlier, earlierOpen, onToggleEarlier, onResume }} /> : null}
      </View>
      {handle ? <ReorderHandle label={sessionTitle(session)} /> : null}
    </Pressable>
  );
});

/** The last message of a closed session, the earlier ones of its conversation, and Resume. */
function LastLine({ session, preview, earlier, earlierOpen, onToggleEarlier, onResume }: Pick<Props, 'session' | 'preview' | 'earlier' | 'earlierOpen' | 'onToggleEarlier' | 'onResume'>) {
  return (
    <View style={styles.line}>
      {preview ? (
        <Text style={styles.preview} numberOfLines={1}>
          {preview}
        </Text>
      ) : (
        <View style={styles.fill} />
      )}
      {earlier ? (
        <Pressable onPress={() => onToggleEarlier?.(session)} hitSlop={8} style={styles.action} accessibilityRole="button" accessibilityLabel={`${earlier} earlier of ${sessionTitle(session)}`} accessibilityState={{ expanded: !!earlierOpen }}>
          <Text style={styles.actionText}>{`+${earlier} earlier`}</Text>
        </Pressable>
      ) : null}
      {onResume ? (
        <Pressable onPress={() => onResume(session)} hitSlop={8} style={styles.action} accessibilityRole="button" accessibilityLabel={`Resume ${sessionTitle(session)}`}>
          <Text style={styles.actionText}>Resume</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    // On a computer the list is in the sidebar, or in the workspace: each has its own background.
    backgroundColor: ON_COMPUTER ? 'transparent' : colors.background,
  },
  // Inside a padded block, such as a project's track.
  inset: { paddingHorizontal: 0 },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
  text: { flex: 1, minWidth: 0, gap: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  fill: { flex: 1, minWidth: 0 },
  title: { flex: 1, color: colors.text, fontSize: 15 },
  // Finished while nobody was looking, as the desktop shows it.
  unread: { color: colors.unread, fontWeight: '600' },
  // As the desktop's project label: the accent, on a faint tint of it.
  project: {
    flexShrink: 1,
    maxWidth: '60%',
    color: colors.accent,
    backgroundColor: 'rgba(128,136,255,0.14)',
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
  folder: { flexShrink: 1, color: colors.textFaint, fontSize: 11.5 },
  ram: { fontSize: 11, fontVariant: ['tabular-nums'] },
  ramHigh: { fontWeight: '600' },
  meta: { flexShrink: 1, color: colors.textFaint, fontSize: 12 },
  preview: { flex: 1, color: colors.textFaint, fontSize: 12 },
  action: { paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  actionText: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  starButton: { paddingHorizontal: 2 },
  stopButton: { width: 24, height: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 6, backgroundColor: 'rgba(224,108,117,0.12)' },
  stopPressed: { opacity: 0.6 },
  star: { fontSize: 15 },
});
