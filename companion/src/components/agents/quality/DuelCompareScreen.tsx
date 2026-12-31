// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two tries, one under the other: files, what to look at, cost and diff, with Keep this one.
import { useIsFetching } from '@tanstack/react-query';
import { Text } from 'react-native';

import { agentKey, useAgentRead, useAgentRequest } from '@/agents/api';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText } from '@/components/form';
import { DUEL_KEPT_NOTE } from '@axiboard/shared/agents-quality-words';
import { DuelSide } from './DuelSide';
import { Page, styles, Waiting } from './parts';

export function DuelCompareScreen({ sessionId }: { sessionId: string }) {
  const read = useAgentRead('get-agent-duel', [sessionId], { timeoutMs: 120_000 });
  useReadOnArrival(read, sessionId);
  const reading = useIsFetching({ queryKey: agentKey('get-agent-duel', [sessionId]) }) > 0;
  const write = useAgentRequest();
  const duel = read.data;
  // Keeping the other one would archive both: nothing is kept until it is known which already is.
  const off = write.busy || reading || !!read.error || !read.online;
  return (
    <Page>
      {duel ? <Text style={styles.title}>{duel.title}</Text> : null}
      {duel === null ? <Text style={styles.note}>This session is not one of a two-agent try.</Text> : null}
      {duel === undefined || read.error ? <Waiting read={read} /> : null}
      <ErrorText>{write.error}</ErrorText>
      {duel?.sides.map((side) => (
        <DuelSide key={side.slot} side={side} kept={duel.kept} disabled={off} onKeep={() => void write.run('keep-agent-duel', [duel.id, side.slot])} />
      ))}
      {duel && duel.kept !== null ? <Text style={styles.note}>{DUEL_KEPT_NOTE}</Text> : null}
      <FactoryButton label="Read again" disabled={!read.online || !read.supported} onPress={() => void read.reload()} />
    </Page>
  );
}
