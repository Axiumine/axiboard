// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Trials tab of an agent: its cases, the comparison of two versions of its instructions, and the calibration.
import type { ReactElement } from 'react';
import { useValue } from '../../state/useStore';
import { ReadState } from './agent-knowledge-state';
import type { AgentTabProps } from './agent-tabs';
import { InstructionsProposal } from './InstructionsProposal';
import { TrialCalibrate } from './TrialCalibrate';
import { TrialCaseEditor } from './TrialCaseEditor';
import { TrialCases } from './TrialCases';
import { TrialRunCard } from './TrialRunCard';
import { editedCase, useTrials } from './trials-reads';

export function TrialsTab({ profile }: Readonly<AgentTabProps>): ReactElement {
  const trials = useTrials(profile.id);
  const edited = useValue(editedCase);
  const { data, reload } = trials;
  return (
    <div className="agp-page">
      <ReadState read={trials}>
        {edited?.agentId === profile.id ? <TrialCaseEditor agentId={profile.id} draft={edited.draft} reload={reload} /> : <TrialCases agentId={profile.id} cases={data.cases} reload={reload} />}
        <InstructionsProposal agent={profile} />
        <TrialRunCard agent={profile} trials={data} reload={reload} />
        <TrialCalibrate agent={profile} trials={data} reload={reload} />
      </ReadState>
    </div>
  );
}
