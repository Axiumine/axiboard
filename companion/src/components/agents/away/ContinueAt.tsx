// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue at 16:10": when the usage of the session is full and the time it resets is known. Once chosen, the session
// goes on by itself at that time.

import { StyleSheet, View } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { spacing } from '@/theme';
import { continueText } from '@axiboard/shared/agents-away-unattended';

export function ContinueAt({ sessionId }: { sessionId: string }) {
  const { data, online } = useAgentRead('get-continue-at', [sessionId], { refetchInterval: 60_000 });
  const { busy, send } = useAgentSend();
  if (!data || data.resetsAt === null) return null;
  const { resetsAt, waitId } = data;
  const press = () => {
    if (busy) return;
    if (waitId) void send('cancel-session-wait', [waitId]);
    else void send('continue-at-reset', [sessionId]);
  };
  return (
    <View style={styles.bar}>
      <FactoryButton label={continueText(resetsAt, !!waitId)} disabled={busy || !online} onPress={press} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
});
