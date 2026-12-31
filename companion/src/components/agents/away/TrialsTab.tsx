// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Trials tab of an agent: its cases, the comparison of two versions of its instructions, and the calibration.

import { useEffect } from 'react';
import { ScrollView, Text } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { openCase, useOpenCase } from '@/agents/away/case-store';
import { useHandoff } from '@/agents/handoff';
import type { AgentTabProps } from '@/agents/tabs';
import { InstructionsProposal } from '@/components/agents/words/InstructionsProposal';
import { ReadState, styles } from './parts';
import { TrialCalibrate } from './TrialCalibrate';
import { TrialCaseEditor } from './TrialCaseEditor';
import { TrialCases } from './TrialCases';
import { TrialRunCard } from './TrialRunCard';

/** A case proposed elsewhere for this agent goes in the form. */
function useProposedCase(agentId: string): void {
  const proposed = useHandoff('trialDraft');
  useEffect(() => {
    if (proposed?.profileId === agentId) openCase(agentId, proposed.draft);
  }, [proposed, agentId]);
}

export function TrialsTab({ profile }: AgentTabProps) {
  const read = useAgentRead('get-agent-trials', [profile.id]);
  const open = useOpenCase((state) => state.open);
  useProposedCase(profile.id);
  const trials = read.data;
  if (!read.supported && read.online) return <Text style={styles.error}>This computer cannot show the trials from here.</Text>;
  return (
    <ScrollView contentContainerStyle={styles.end} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <ReadState read={read} />
      {open?.agentId === profile.id ? <TrialCaseEditor key={open.opening} open={open} online={read.online} /> : trials ? <TrialCases agentId={profile.id} cases={trials.cases} online={read.online} /> : null}
      {trials ? (
        <>
          <InstructionsProposal agent={profile} />
          <TrialRunCard agent={profile} trials={trials} online={read.online} />
          <TrialCalibrate agent={profile} trials={trials} online={read.online} />
        </>
      ) : null}
    </ScrollView>
  );
}
