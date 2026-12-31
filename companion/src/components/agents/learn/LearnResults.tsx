// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What came of a question about an agent that exists: the proposals that now wait, or the changes of a tidier memory,
// one at a time. There is no way to accept them all at once.

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Hint, PrimaryButton } from '@/components/form';
import { useConnection } from '@/store/connection';
import { changeText, proposalsText, skippedText, tidyEndText } from '@axiboard/shared/agents-learn-words';
import type { AgentLearnResult } from '@axiboard/shared/remote/dto-agents-learn';
import { colors, spacing } from '@/theme';
import { QuietButton } from './LearnPage';

type Result<Kind> = Extract<AgentLearnResult, { kind: Kind }>;

export function ProposalsResult({ result, onReview }: { result: Result<'proposals'>; onReview: (tab: 'skills' | 'memory') => void }) {
  const { items, skipped } = result;
  const tabs = [...new Set(items.map((item) => (item.type === 'skill' ? ('skills' as const) : ('memory' as const))))];
  return (
    <>
      <Text style={styles.text}>{proposalsText(items.length)}</Text>
      {items.map((item) => (
        <View key={`${item.type}\n${item.title}`} style={styles.item}>
          <Text style={styles.text}>{item.type === 'skill' ? `Skill: ${item.title}` : item.title}</Text>
          <Text style={styles.quote}>“{item.quote}”</Text>
        </View>
      ))}
      {skipped ? <Hint>{skippedText(skipped)}</Hint> : null}
      {tabs.map((tab) => (
        <QuietButton key={tab} label={`Review in ${tab === 'skills' ? 'Skills' : 'Memory'}`} onPress={() => onReview(tab)} />
      ))}
    </>
  );
}

export function TidyResult({ result, busy, onApply }: { result: Result<'tidy'>; busy: boolean; onApply: (index: number) => Promise<boolean> }) {
  const [index, setIndex] = useState(0);
  const online = useConnection((s) => s.status.state === 'online');
  const change = result.changes[index];
  if (!change) return <Text style={styles.text}>{tidyEndText(result.changes.length)}</Text>;
  const accept = async () => {
    if (await onApply(index)) setIndex(index + 1);
  };
  return (
    <>
      <Text style={styles.text}>{changeText(index, result.changes.length, change)}</Text>
      <View style={styles.item} accessibilityLabel="Proposed change">
        {change.before.map((entry) => (
          <Text key={entry.id} style={styles.removed} accessibilityLabel={`Removed: ${entry.text}`}>
            {entry.text}
          </Text>
        ))}
        {change.text ? (
          <Text style={styles.added} accessibilityLabel={`Added: ${change.text}`}>
            {change.text}
          </Text>
        ) : null}
      </View>
      <PrimaryButton label="Accept" busy={busy} disabled={!online} onPress={() => void accept()} />
      <QuietButton label="Skip" disabled={busy} onPress={() => setIndex(index + 1)} />
    </>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.text, fontSize: 14, lineHeight: 20 },
  item: { gap: spacing.xs, padding: spacing.md, borderRadius: 8, backgroundColor: colors.surface },
  quote: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  removed: { color: colors.danger, fontSize: 14, textDecorationLine: 'line-through' },
  added: { color: colors.running, fontSize: 14 },
});
