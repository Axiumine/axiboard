// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// On an agent's Overview: what it used this week, and what of it goes on with nobody there.

import { Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { openHandOver, openUnattended } from '@/agents/routes';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Section } from '@/components/project/Section';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { AWAY_WORDS, awayText, countOf } from '@axiboard/shared/agents-away-unattended';
import { ReadState, styles } from './parts';

function WeekCard({ profile }: { profile: AgentProfile }) {
  const read = useAgentRead('get-agent-usage', [profile.id]);
  const usage = read.data;
  if (!read.supported && read.online) return null;
  return (
    <Section title={AWAY_WORDS.week}>
      <ReadState read={read} />
      {usage ? (
        <>
          <Text style={styles.note}>{countOf(usage.sessions, 'session')}</Text>
          <Text style={styles.strong}>
            {countOf(usage.tokens, 'token')}
            {usage.weeklyTokens ? ` of ${usage.weeklyTokens.toLocaleString('en-US')}` : ''}
          </Text>
          {usage.costUsd === null ? null : (
            <Text style={styles.text}>
              At API prices about ${usage.costUsd.toFixed(2)}
              {usage.isPartial ? AWAY_WORDS.unknownPrices : ''}
            </Text>
          )}
        </>
      ) : null}
    </Section>
  );
}

function AwayCard({ profile }: { profile: AgentProfile }) {
  const read = useAgentRead('get-unattended-state', []);
  if (!read.supported && read.online) return null;
  const own = read.data?.night.filter((item) => item.profileId === profile.id);
  return (
    <Section title={AWAY_WORDS.away}>
      <ReadState read={read} />
      {own ? <Text style={styles.text}>{awayText(own)}</Text> : null}
      <View style={styles.buttons}>
        <FactoryButton label={`${AWAY_WORDS.handOver}…`} onPress={() => openHandOver({ profileId: profile.id })} />
        <FactoryButton label="Show" accessibilityLabel={`Show: ${AWAY_WORDS.away}`} onPress={openUnattended} />
      </View>
    </Section>
  );
}

export function UnattendedCards({ profile }: { profile: AgentProfile }) {
  return (
    <>
      <WeekCard profile={profile} />
      <AwayCard profile={profile} />
    </>
  );
}
