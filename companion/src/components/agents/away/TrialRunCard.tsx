// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: the two versions of the instructions on every case, said what it costs before it starts, and the result with its
// yes and its no.

import { Alert, Text, View } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { AGENT_CLI_LABELS } from '@/agents/model';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Section } from '@/components/project/Section';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import type { TrialOverview } from '@axiboard/shared/agent-trials';
import { planText, TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { styles } from './parts';
import { TrialLastRun } from './TrialLastRun';

/**
 * The question before a run or a calibration, whole: its first line is the title. The dialog can stay open while the
 * computer's side changes, so on OK it is planned again: what changed is asked again, and nothing starts.
 */
export async function askBeforeSpending(plan: () => Promise<string | null>, start: () => void): Promise<void> {
  const ask = (text: string) => {
    const [title, ...rest] = text.split('\n\n');
    const confirm = async () => {
      const now = await plan();
      if (now === text) start();
      else if (now !== null) ask(now);
    };
    Alert.alert(title!, rest.join('\n\n'), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'OK', onPress: () => void confirm() },
    ]);
  };
  const first = await plan();
  if (first !== null) ask(first);
}

export function TrialRunCard({ agent, trials, online }: { agent: AgentProfile; trials: TrialOverview; online: boolean }) {
  const { busy, send } = useAgentSend();
  const { run: last, busyWith, cases } = trials;
  const planned = async () => {
    const plan = await send('plan-agent-trials', [agent.id]);
    return plan && planText(agent.cli, plan, AGENT_CLI_LABELS);
  };
  const run = () => askBeforeSpending(planned, () => void send('start-agent-trials', [agent.id]));
  const running = busyWith === agent.id;
  return (
    <Section title={TRIAL_WORDS.compare}>
      <Text style={styles.note}>{trials.proposal ? TRIAL_WORDS.againstProposal : TRIAL_WORDS.againstPrevious}</Text>
      <View style={styles.buttons}>{running ? <FactoryButton label="Stop" danger disabled={busy || !online} onPress={() => void send('stop-agent-trials', [])} /> : <FactoryButton label="Run…" disabled={busy || !online || !!busyWith || !cases.length} onPress={() => void run()} />}</View>
      {!running && busyWith ? <Text style={styles.note}>{TRIAL_WORDS.othersRun}</Text> : null}
      {last ? <TrialLastRun agentId={agent.id} last={last} online={online} /> : null}
    </Section>
  );
}
