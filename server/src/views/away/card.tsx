// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// On an agent's Overview, as the desktop's two cards: what it used this week, and what of it goes on with nobody there.
// "h" hands work over to it and "w" shows the queue. Its limit of the week is set in its Settings.
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { AWAY_WORDS, awayText, countOf } from '@axiboard/shared/agents-away-unattended';
import type { AgentUsage } from '@axiboard/shared/remote/dto-agents-unattended';
import type { ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { request } from '../agents/data';
import { mayStartSessions } from '../agents/model';

function weekText({ tokens, sessions, weeklyTokens, costUsd, isPartial }: AgentUsage): string {
  const limit = weeklyTokens ? ` of ${weeklyTokens.toLocaleString('en-US')}` : '';
  const unknown = isPartial ? AWAY_WORDS.unknownPrices : '';
  const cost = costUsd === null ? '' : `\nAt API prices about $${costUsd.toFixed(2)}${unknown}`;
  return `${countOf(tokens, 'token')}${limit} · ${countOf(sessions, 'session')}${cost}`;
}

export function AwayCard({ agent, focused }: Readonly<{ agent: AgentProfile; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const { id } = agent;
  const usage = useLoaded(`agent-usage:${id}`, (link) => request(link, 'get-agent-usage', id), ['agent-profiles-changed']);
  const state = useLoaded('away', (link) => request(link, 'get-unattended-state'), ['unattended-changed']);
  const handOver = mayStartSessions(agent) ? [{ key: 'h', label: AWAY_WORDS.handOver.toLowerCase(), run: () => navigation.open('away.hand-over', { focusOn: { agent: id } }) }] : [];
  useKeys(focused, [...handOver, { key: 'w', label: AWAY_WORDS.away.toLowerCase(), run: () => navigation.open('away.main', {}) }]);
  const week = usage.data ? weekText(usage.data) : (usage.error ?? 'Loading…');
  const own = state.data ? awayText(state.data.night.filter((item) => item.profileId === id)) : (state.error ?? 'Loading…');
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={AWAY_WORDS.week} tone="accent" />
      <Message text={week} />
      <Message text={AWAY_WORDS.away} tone="accent" />
      <Message text={own} />
    </box>
  );
}
