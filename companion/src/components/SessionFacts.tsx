// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second line of a session's row, the same in every list: what the session is doing, its track, its agent, who started it
// and how many it started.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AgentMark } from '@/components/agents/AgentBadge';
import type { TrackTag } from '@/projects/track-tags';
import { launchChips } from '@/sessions/launches';
import type { RowState, Session } from '@/sessions/model';
import { chrome, rowColors as colors } from '@/theme';
import { ROW_STATE_WORDS } from '@axiboard/shared/session-state-word';

export const STATE_COLORS: Record<RowState, string> = {
  attention: colors.attention,
  busy: colors.accent,
  // The same grey as the sessions count on a project row: work goes on, but it is not the main agent's.
  subagent: colors.textFaint,
  unread: colors.unread,
  running: colors.running,
  idle: 'transparent',
};

/** What a row says of each state: the words of the computer's rows. */
export const STATE_WORDS: Readonly<Record<RowState, string>> = {
  attention: ROW_STATE_WORDS.attention,
  busy: ROW_STATE_WORDS.working,
  subagent: ROW_STATE_WORDS.working,
  unread: ROW_STATE_WORDS.ready,
  running: ROW_STATE_WORDS.idle,
  idle: ROW_STATE_WORDS.stopped,
};

/** The states that ask for the user say so in their colour. */
const ASKS: ReadonlySet<RowState> = new Set(['attention', 'unread']);

function StateMark({ state }: { state: RowState }) {
  return (
    <View style={styles.state}>
      <View style={[styles.dot, state === 'idle' ? styles.closed : { backgroundColor: STATE_COLORS[state] }]} />
      <Text style={[styles.word, ASKS.has(state) && { color: STATE_COLORS[state], fontWeight: '600' }]} numberOfLines={1}>
        {STATE_WORDS[state]}
      </Text>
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
  state: RowState;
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
