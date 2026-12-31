// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials of one agent and the results of its versions, read from main, and the case that is being written.
import type { TrialCaseDraft, TrialOverview, VersionResults } from '../../../../shared/src/agent-trials';
import { ObservableValue } from '../../state/observable';
import { useAgentData, type AgentData } from './agent-knowledge-data';

const NO_TRIALS: TrialOverview = { cases: [], proposal: null, run: null, calibration: null, busyWith: null };
const NO_RESULTS: VersionResults[] = [];

export const useTrials = (id: string): AgentData<TrialOverview> => useAgentData<TrialOverview>(`trials:${id}`, () => window.api.getAgentTrials(id), NO_TRIALS);

export const useResults = (id: string): AgentData<VersionResults[]> => useAgentData<VersionResults[]>(`results:${id}`, () => window.api.getAgentResults(id), NO_RESULTS);

/** The case open in the form of an agent's Trials tab; none while it is closed. */
export const editedCase = new ObservableValue<{ agentId: string; draft: TrialCaseDraft } | null>(null);

export const BLANK_CASE: TrialCaseDraft = { name: '', request: '', projectId: '', folder: '', commit: 'HEAD', expectations: [{ kind: 'command', command: '', minutes: 5 }] };
