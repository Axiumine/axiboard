// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { actionsOf, conversationOpens, sessionRow } from '@/activity/model';
import { useTimeline } from '@/activity/queries';
import { SwitchRow } from '@/components/form';
import type { Project } from '@/projects/model';
import { useOpenSession } from '@/projects/open-session';
import { colors, spacing } from '@/theme';
import type { ActivitySession } from '@axiboard/shared/activity-types';
import { Section } from '../project/Section';
import { ActionLine } from './ActionLine';
import { AgentFilter } from './AgentFilter';
import { ActivityButton, Empty, Failure, Loading, Note, activityStyles } from './ActivityParts';

/** The actions of a list of pages, a page at a time: the button that asks for the next one says it is asking. */
export function MoreButton({ query }: { query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) {
  if (!query.hasNextPage) return null;
  return (
    <View style={activityStyles.actions}>
      <ActivityButton
        label="Show more"
        busy={query.isFetchingNextPage}
        onPress={() => {
          void query.fetchNextPage();
        }}
      />
    </View>
  );
}

/**
 * One session's timeline, from its first action: the hour, the tool, its target, how it ended and how long it took, the subagent's
 * mark. Only the errors, or one agent's actions, when asked; a way to open the conversation when the session is on the phone. "‹ Sessions" goes back.
 */
export function ActivityTimeline({ project, session, hasCost, onBack }: { project: Project; session: ActivitySession | null; hasCost: boolean; onBack: () => void }) {
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [agent, setAgent] = useState('');
  const openSession = useOpenSession();
  const sessionId = session?.sessionId ?? null;
  const query = useTimeline(project.id, sessionId, errorsOnly, agent);
  const actions = actionsOf(query.data?.pages);
  const row = session ? sessionRow(session, hasCost) : null;
  const nothing = errorsOnly ? 'No action of this session failed.' : 'No action was read for this session.';
  return (
    <View>
      <Pressable onPress={onBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to the sessions">
        <Text style={styles.backText}>‹ Sessions</Text>
      </Pressable>
      <Section title={row?.title ?? 'Session'}>
        {row ? (
          <Text style={styles.detail}>
            {row.detail}
            {row.cost ? ` · ${row.cost}` : ''}
          </Text>
        ) : (
          <Empty>This session is not in the period.</Empty>
        )}
        {sessionId && conversationOpens(project, sessionId) ? (
          <View style={activityStyles.actions}>
            <ActivityButton label="Open the conversation" onPress={() => openSession(sessionId)} />
          </View>
        ) : null}
        <SwitchRow label="Only the errors" value={errorsOnly} onChange={setErrorsOnly} />
      </Section>
      <Section title="Timeline">
        <AgentFilter agents={query.data?.pages[0]?.agents} value={agent} onChange={setAgent} />
        {query.isLoading || query.isPlaceholderData ? <Loading /> : null}
        <Failure error={query.error} />
        {/* The last filter's answer is not this one's: of it, only the agents to choose from stay. */}
        {query.isPlaceholderData ? null : (
          <>
            {actions.map((action) => (
              <ActionLine key={action.id} action={action} />
            ))}
            {query.data && !actions.length ? <Empty>{agent ? 'No action matches.' : nothing}</Empty> : null}
            <MoreButton query={query} />
          </>
        )}
        <Note>The tool, what it was aimed at and how it ended: never what it answered. ✓ done, ✗ failed, ⊘ stopped, … no result yet.</Note>
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backText: { color: colors.accent, fontSize: 15 },
  detail: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
});
