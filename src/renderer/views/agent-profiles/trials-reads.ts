// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials of one agent and the results of its versions, read from main, and the case that is being written.
import type { TrialCaseDraft, TrialOverview, VersionResults } from '../../../../shared/src/agent-trials';
import { ObservableValue } from '../../state/observable';
import { confirmOnTarget } from '../../ui/overlay-target';
import { useAgentData, type AgentData } from './agent-knowledge-data';

const NO_TRIALS: TrialOverview = { cases: [], proposal: null, run: null, calibration: null, busyWith: null };
const NO_RESULTS: VersionResults[] = [];

export const useTrials = (id: string): AgentData<TrialOverview> => useAgentData<TrialOverview>(`trials:${id}`, () => window.api.getAgentTrials(id), NO_TRIALS);

export const useResults = (id: string): AgentData<VersionResults[]> => useAgentData<VersionResults[]>(`results:${id}`, () => window.api.getAgentResults(id), NO_RESULTS);

/** The case open in the form of an agent's Trials tab; none while it is closed. */
export const editedCase = new ObservableValue<{ agentId: string; draft: TrialCaseDraft; from?: TrialCaseDraft } | null>(null);

/** Whether the open case holds something not saved. One that was filled in for the user (no `from`) always does. */
export function isCaseUnsaved(): boolean {
  const open = editedCase.get();
  return !!open && (!open.from || JSON.stringify(open.draft) !== JSON.stringify(open.from));
}

let openings = 0;

/** Which opening of the form this is: what is asked for one case must not close the next. */
export const caseOpening = (): number => openings;

/** Puts a case in the form, once what another one holds is given up; false when the user keeps it. */
export function openCase(agentId: string, draft: TrialCaseDraft, from?: TrialCaseDraft): boolean {
  if (isCaseUnsaved() && !confirmOnTarget('Discard the case you are writing?')) return false;
  openings += 1;
  editedCase.set(from ? { agentId, draft, from } : { agentId, draft });
  return true;
}

export const BLANK_CASE: TrialCaseDraft = { name: '', request: '', projectId: '', folder: '', commit: 'HEAD', expectations: [{ kind: 'command', command: '', minutes: 5 }] };
