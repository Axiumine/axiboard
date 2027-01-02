// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { VoiceAllowedDto } from '@axiboard/shared/remote/dto-voice';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Hint } from '@/components/form';
import { Section } from '@/components/project/Section';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

const TITLE = 'Allowed to think about your tasks';
const WHAT = 'The CLIs you said yes to, when the voice asked or when a session asked one of your agents. They get your task, the names of your projects and what is asked. Taking a yes back takes it for both, and you are asked again before anything is sent.';
const KEY = ['voice-thinkers'];

/** The CLIs that have the user's yes, and a way to take each back. Nothing without one: the computer asks the first time. */
export function VoiceThinkers() {
  const online = useConnection((s) => s.status.state === 'online');
  const isKnown = useCapability('get-voice-thinkers');
  const [said, setSaid] = useState('');
  const { data = [] } = useQuery({ queryKey: KEY, queryFn: () => request('get-voice-thinkers'), enabled: online && isKnown, refetchOnMount: 'always' });
  const takeBack = async ({ provider, label }: VoiceAllowedDto) => {
    try {
      queryClient.setQueryData(KEY, await request('disallow-voice-thinker', [provider]));
      setSaid(`${label} gets nothing more until you say yes again.`);
    } catch {
      setSaid(`${label} still has your yes: it could not be taken back. Try again.`);
    }
  };
  if (!data.length && !said) return null;
  return (
    <Section title={TITLE}>
      <Hint>{WHAT}</Hint>
      {data.map((thinker) => (
        <View key={thinker.provider} style={styles.row}>
          <Text style={styles.name}>{thinker.label}</Text>
          <FactoryButton label="Stop allowing" accessibilityLabel={`Stop allowing ${thinker.label}`} onPress={() => void takeBack(thinker)} />
        </View>
      ))}
      {said ? <Hint>{said}</Hint> : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  name: { color: colors.text, fontSize: 15, flexShrink: 1 },
});
