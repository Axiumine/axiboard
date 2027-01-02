// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second line of a session's row, the same in every list: what the session is doing, its track, its agent, who started it
// and how many it started.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { AgentMark } from '@/components/agents/AgentBadge';
import { AwaitingMark } from '@/components/session-extras/AwaitingMark';
import type { TrackTag } from '@/projects/track-tags';
import { launchChips } from '@/sessions/launches';
import type { Session, ShownState } from '@/sessions/model';
import { chrome, rowColors as colors } from '@/theme';
import { ROW_STATE_WORDS } from '@axiboard/shared/session-state-word';

export const STATE_COLORS: Record<ShownState, string> = {
  attention: colors.attention,
  busy: colors.accent,
  // The same grey as the sessions count on a project row: work goes on, but it is not the main agent's.
  subagent: colors.textFaint,
  awaiting: colors.textDim,
  unread: colors.unread,
  running: colors.running,
  idle: 'transparent',
};

/** The dot of a state: full, or only its outline for a session that awaits something else than you, which is no work and no news. */
export const dotOf = (state: ShownState): ViewStyle => (state === 'awaiting' ? { borderWidth: 1.5, borderColor: STATE_COLORS.awaiting } : { backgroundColor: STATE_COLORS[state] });

/** What a row says of each state: the words of the computer's rows. */
export const STATE_WORDS: Readonly<Record<ShownState, string>> = {
  attention: ROW_STATE_WORDS.attention,
  busy: ROW_STATE_WORDS.working,
  subagent: ROW_STATE_WORDS.working,
  awaiting: ROW_STATE_WORDS.awaiting,
  unread: ROW_STATE_WORDS.ready,
  running: ROW_STATE_WORDS.idle,
  idle: ROW_STATE_WORDS.stopped,
};

/** The states that ask for the user say so in their colour. */
const ASKS: ReadonlySet<ShownState> = new Set(['attention', 'unread']);

/** One that awaits says what in place of the word, which would say less (AwaitingMark). */
function StateMark({ state }: { state: ShownState }) {
  return (
    <View style={styles.state}>
      <View style={[styles.dot, state === 'idle' ? styles.closed : dotOf(state)]} />
      {state === 'awaiting' ? null : (
        <Text style={[styles.word, ASKS.has(state) && { color: STATE_COLORS[state], fontWeight: '600' }]} numberOfLines={1}>
          {STATE_WORDS[state]}
        </Text>
      )}
    </View>
  );
}

/** Who started the session and how many it started, a chip each. */
function LaunchChips({ session, launches }: { session: Session; launches: ReadonlyMap<string, Session> }) {
  return launchChips(session, launches).map((chip) => (
    <Text key={chip} style={[styles.chip, chip.startsWith('⇢') ? styles.whole : null]} numberOfLines={1}>
      {chip}
    </Text>
  ));
}

type Props = {
  session: Session;
  state: ShownState;
  track?: TrackTag | null | undefined;
  launches?: ReadonlyMap<string, Session> | undefined;
  /** Under the name of the agent the row does not say it again. */
  hidesAgent?: boolean | undefined;
  /** What comes before the track: the project. */
  children?: ReactNode;
};

export function SessionFacts({ session, state, track, launches, hidesAgent, children }: Props) {
  return (
    <View style={styles.line}>
      <StateMark state={state} />
      <AwaitingMark sessionId={session.sessionId} />
      {children}
      {track ? (
        <Text style={[styles.track, { color: track.fg, backgroundColor: track.bg }]} numberOfLines={1}>
          {track.name}
        </Text>
      ) : null}
      {hidesAgent ? null : <AgentMark agentId={session.agentId} name={session.agentName} />}
      {launches ? <LaunchChips session={session} launches={launches} /> : null}
    </View>
  );
}

const TAG = { flexShrink: 1, fontSize: 11, fontWeight: '600', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, overflow: 'hidden' } as const;

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  state: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  closed: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.textFaint },
  word: { color: colors.textDim, fontSize: 12 },
  track: TAG,
  // As the desktop's launch chip: the accent, on a faint tint of it.
  chip: { ...TAG, color: colors.accent, backgroundColor: chrome.list.selected ?? 'rgba(128,136,255,0.14)' },
  whole: { flexShrink: 0 },
});
