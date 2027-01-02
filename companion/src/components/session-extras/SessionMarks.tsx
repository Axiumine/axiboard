// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's marks on a session's row and card: its pull request, that it has gone quiet, what it awaits, and when it comes back.
import { StyleSheet, Text } from 'react-native';

import { SendBackMark } from '@/components/agents/away/SendBackMark';
import { ConflictMark } from '@/components/agents/quality/ConflictMark';
import { useMinute } from '@/projects/queries';
import { useSessionsLater } from '@/session-extras/later';
import { useSessionPullRequests } from '@/session-extras/pull-requests';
import { useConnection } from '@/store/connection';
import { rowColors as colors } from '@/theme';
import { AwaitingMark } from './AwaitingMark';
import { mainPullRequest, pullRequestShort, pullRequestText, toneOf, type PullRequestTone } from '@axiboard/shared/session-next-step';
import { quietShort, quietText } from '@axiboard/shared/session-quiet-text';
import { snoozeWakeDescription } from '@axiboard/shared/snooze';

const TONES: Record<PullRequestTone, string> = {
  open: colors.running,
  draft: colors.textDim,
  trouble: colors.danger,
  merged: colors.accent,
  closed: colors.textFaint,
  unknown: colors.textFaint,
};

export function SessionMarks({ sessionId }: { sessionId: string }) {
  const pulls = useSessionPullRequests().bySession[sessionId];
  const later = useSessionsLater().bySession[sessionId];
  const quiet = useConnection((s) => s.live[sessionId]?.quiet);
  const now = useMinute();
  const pr = pulls ? mainPullRequest(pulls) : undefined;
  return (
    <>
      {quiet ? (
        <Text style={[styles.mark, styles.quiet]} numberOfLines={1} accessibilityLabel={quietText(quiet, now)}>
          {quietShort(quiet, now)}
        </Text>
      ) : null}
      <AwaitingMark sessionId={sessionId} />
      {pr ? (
        <Text style={[styles.mark, { color: TONES[toneOf(pr)] }]} numberOfLines={1} accessibilityLabel={pullRequestText(pr, now)}>
          {pullRequestShort(pulls ?? [])}
        </Text>
      ) : null}
      <ConflictMark sessionId={sessionId} />
      <SendBackMark sessionId={sessionId} />
      {later ? <Text style={styles.mark} numberOfLines={1} accessibilityLabel={`Set aside until ${snoozeWakeDescription(later.until)}`}>{`⏰ ${snoozeWakeDescription(later.until)}`}</Text> : null}
    </>
  );
}

const styles = StyleSheet.create({
  mark: { color: colors.textFaint, fontSize: 11 },
  quiet: { color: colors.attention },
});
