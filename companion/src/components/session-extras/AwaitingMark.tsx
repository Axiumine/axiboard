// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's mark of a session whose turn is over: what it waits for that is not the user, with a grey hourglass that
// does not move, or else what its CLI still runs in the background. Nothing while it works or asks for something.
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { useMinute } from '@/projects/queries';
import { sessionState } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors } from '@/theme';
import type { LiveState } from '@axiboard/shared/remote/dto';
import { awaitingShort, awaitingText, backgroundShort, backgroundText } from '@axiboard/shared/session-awaiting-text';

function Words({ awaiting, background }: Pick<LiveState, 'awaiting' | 'background'>) {
  const minute = useMinute();
  // What it says can be newer than the minute.
  const now = Math.max(minute, awaiting?.since ?? background?.since ?? 0);
  if (awaiting)
    return (
      <View style={styles.mark} accessible accessibilityLabel={awaitingText(awaiting, now)}>
        <Ionicons name="hourglass-outline" size={11} color={colors.textDim} />
        <Text style={styles.text} numberOfLines={1}>
          {awaitingShort(awaiting, now)}
        </Text>
      </View>
    );
  return background ? (
    <Text style={styles.text} numberOfLines={1} accessibilityLabel={backgroundText(background, now)}>
      {backgroundShort(background, now)}
    </Text>
  ) : null;
}

/** What the computer says of a session that neither works nor asks for something. */
const shownOf = ({ live, notices }: Pick<ReturnType<typeof useConnection.getState>, 'live' | 'notices'>, sessionId: string): LiveState | undefined => (!notices?.attention.has(sessionId) && sessionState(live[sessionId]) === 'running' ? live[sessionId] : undefined);

export function AwaitingMark({ sessionId }: { sessionId: string }) {
  const live = useConnection((s) => shownOf(s, sessionId));
  return live?.awaiting || live?.background ? <Words awaiting={live.awaiting} background={live.background} /> : null;
}

/** What a session awaits, for the words of its row, which a screen reader reads in place of the mark: hours, not minutes that pass. */
export const useAwaitingWords = (sessionId: string): string | null =>
  useConnection((s) => {
    const awaiting = shownOf(s, sessionId)?.awaiting;
    return awaiting ? awaitingText(awaiting, awaiting.since).replace(/\.$/, '') : null;
  });

const styles = StyleSheet.create({
  mark: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1 },
  text: { flexShrink: 1, color: colors.textDim, fontSize: 11 },
});
