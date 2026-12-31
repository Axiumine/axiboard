// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// On a session's row: "orders.ts also changed by Refactor". A warning, never a block.
import { StyleSheet, Text } from 'react-native';

import { agentKey, useAgentRead } from '@/agents/api';
import { useTurnEnded } from '@/agents/quality/useTurnEnded';
import { queryClient } from '@/remote/query';
import { colors } from '@/theme';
import { conflictSentence } from '@axiboard/shared/agents-quality-checks';

/** One read for every row; the computer's events make it old, and so does a turn that ends. */
const readAgain = () => void queryClient.invalidateQueries({ queryKey: agentKey('get-file-conflicts') }, { cancelRefetch: false });

export function ConflictMark({ sessionId }: { sessionId: string }) {
  const read = useAgentRead('get-file-conflicts', []);
  useTurnEnded(sessionId, readAgain);
  const found = read.data?.[sessionId];
  const first = found?.[0];
  if (!found || !first) return null;
  const rest = found.length - 1;
  return (
    <Text style={styles.mark} numberOfLines={1} accessibilityLabel={found.map((one) => `${conflictSentence(one)} (${one.path})`).join(', ')}>
      {conflictSentence(first)}
      {rest ? ` +${rest}` : ''}
    </Text>
  );
}

const styles = StyleSheet.create({ mark: { flexShrink: 1, color: colors.attention, fontSize: 11 } });
