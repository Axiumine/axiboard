// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over a session: the last verdict on its work, the two tries it is one of, what its branch changed, and the note of a
// session that is back from Later.
import { useQuery } from '@tanstack/react-query';
import { ScrollView, StyleSheet, View } from 'react-native';

import { askAgents } from '@/agents/api';
import { useSessionById } from '@/agents/quality/useSession';
import { openBranch, openDuelCompare, openReview } from '@/agents/routes';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { useCapability, useConnection } from '@/store/connection';
import { spacing } from '@/theme';
import { branchTitle, findingsCount } from '@axiboard/shared/agents-quality-checks';
import { VERDICT_TEXT } from '@axiboard/shared/agents-quality-words';
import { ResumeNote } from './ResumeNote';
import { useBranchReport } from './useBranchReport';
import { useReviews } from './useReviews';

/** Whether the session is one of a two-agent try: asked once, as the answer reads both diffs. */
function useIsTry(sessionId: string): boolean {
  const can = useCapability('get-agent-duel');
  const online = useConnection((s) => s.status.state === 'online');
  const read = useQuery({ queryKey: ['agent-duel-of', sessionId], queryFn: async () => !!(await askAgents('get-agent-duel', [sessionId])), enabled: can && online, staleTime: Infinity });
  return can && !!read.data;
}

/** The last verdict, the two tries and what the branch changed; nothing when there is none of them. */
export function QualityButtons({ sessionId, small }: { sessionId: string; small?: boolean }) {
  const last = useReviews(sessionId).data?.[0];
  const isTry = useIsTry(sessionId);
  const session = useSessionById(sessionId);
  const report = useBranchReport(sessionId, !!session && session.type !== 'terminal').data;
  const count = report ? findingsCount(report) : 0;
  const changed = !!report && !!(count || report.testFiles.length || report.removedTests.length);
  if (!last && !isTry && !changed) return null;
  return (
    <ScrollView horizontal style={styles.row} contentContainerStyle={[styles.buttons, small && styles.banded]}>
      {last ? <FactoryButton small={small} label={`Review: ${VERDICT_TEXT[last.verdict]}${last.stale ? ' (outdated)' : ''}`} danger={last.verdict === 'issues'} onPress={() => openReview(sessionId)} /> : null}
      {isTry ? <FactoryButton small={small} label="Compare the two tries" onPress={() => openDuelCompare(sessionId)} /> : null}
      {changed ? <FactoryButton small={small} label={branchTitle(count)} accessibilityLabel={`${branchTitle(count)}: what this branch changed`} onPress={() => openBranch(sessionId)} /> : null}
    </ScrollView>
  );
}

/** `noteOnly`: the screen shows the buttons elsewhere. */
export function QualityBar({ sessionId, noteOnly = false }: { sessionId: string; noteOnly?: boolean }) {
  return (
    <View>
      {noteOnly ? null : <QualityButtons sessionId={sessionId} />}
      <View style={styles.note}>
        <ResumeNote key={sessionId} sessionId={sessionId} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexGrow: 0 },
  buttons: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  banded: { paddingHorizontal: 0, paddingVertical: 0, alignItems: 'center' },
  note: { paddingHorizontal: spacing.lg },
});
