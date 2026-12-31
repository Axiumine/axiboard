// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change of the instructions that waits: its difference, what the trials said of it, and the yes and the no.

import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { useSessionName, useShowAgentTab } from '@/agents/words/reads';
import { ActivityButton } from '@/components/activity/ActivityParts';
import { PrimaryButton } from '@/components/form';
import { DiffLines } from '@/components/git/DiffLines';
import { mono } from '@/components/git/diff-style';
import { spacing } from '@/theme';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { proposalScore } from '@axiboard/shared/agents-words-overview';
import { lineDiff } from '@axiboard/shared/git-line-diff';
import { Card, words } from './parts';

/** Two texts of the instructions, one under the other's lines. */
export function TextDiff({ before, after }: { before: string; after: string }) {
  const lines = useMemo(() => lineDiff(before, after), [before, after]);
  if (!lines.length) return <Text style={words.dim}>No difference.</Text>;
  // Past what a difference can follow, the new text whole: a proposal is not accepted unread.
  const isWhole = lines[0]?.kind === 'meta';
  return (
    <ScrollView style={styles.diff} nestedScrollEnabled>
      <DiffLines lines={lines} style={styles.line} />
      {isWhole ? (
        <Text style={[words.text, styles.line]} selectable>
          {after}
        </Text>
      ) : null}
    </ScrollView>
  );
}

export function InstructionsProposal({ agent }: { agent: AgentProfile }) {
  const { data } = useAgentRead('get-agent-trials', [agent.id]);
  const { busy, send } = useAgentSend();
  const sessionName = useSessionName();
  const showTab = useShowAgentTab();
  const proposal = data?.proposal;
  if (!proposal) return null;
  const score = proposalScore(proposal, data.run);
  const decide = (accept: boolean) => {
    if (!busy) void send('decide-agent-proposal', [agent.id, accept]);
  };
  const from = proposal.sourceSessionId ? `proposed by “${sessionName(proposal.sourceSessionId, 'a session')}”` : 'yours, to try first';
  return (
    <Card title="A change of the instructions" meta={from}>
      <Text style={words.text}>{score ? `Trials: ${score}.` : 'Not tried yet. It is not used until you accept it.'}</Text>
      <TextDiff before={agent.instructions} after={proposal.instructions} />
      <PrimaryButton label="Accept" busy={busy} onPress={() => decide(true)} />
      <View style={words.buttons}>
        <ActivityButton label="Discard" disabled={busy} onPress={() => decide(false)} />
        <ActivityButton label="Trials" onPress={() => showTab('trials')} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  diff: { maxHeight: 280, marginTop: spacing.sm },
  line: { fontFamily: mono, fontSize: 12, lineHeight: 17 },
});
