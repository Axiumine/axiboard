// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of an agent's Overview: who started a session, what its memory holds, what a version cost, and the
// permissions that differ from the folder's.
//
// Shared with the phone app: no DOM, no Node.
import type { AgentMemory } from './agent-knowledge';
import type { AgentProfile, AgentSessionRow } from './agent-profile';
import { trialScore, type InstructionProposal, type TrialRun, type VersionResults } from './agent-trials';

/** Who started it. `nameOf` names the session it came from. */
function howStarted({ how, fromSessionId }: Pick<AgentSessionRow, 'how' | 'fromSessionId'>, nameOf: (sessionId: string) => string): string {
  const from = fromSessionId ? `“${nameOf(fromSessionId)}”` : '';
  if (how === 'asked') return from ? `asked from ${from}` : 'asked by you';
  if (how === 'called') return from ? `asked by the session ${from}` : 'asked by a session';
  return how === 'scheduled' ? 'schedule' : 'started by you';
}

/** `ageOf` says how long ago a date was. */
function memoryWords(entries: readonly AgentMemory[], ageOf: (at: string) => string): string {
  const inUse = entries.filter((entry) => entry.state === 'active');
  const proposed = entries.filter((entry) => entry.state === 'proposed').length;
  const last = inUse.map((entry) => entry.updatedAt).sort((a, b) => b.localeCompare(a))[0];
  const words = [inUse.length === 1 ? '1 memory' : `${inUse.length} memories`, proposed ? `${proposed} to approve` : ''].filter(Boolean).join(', ');
  return last ? `${words}. Last one ${ageOf(last)}.` : `${words}.`;
}

function costText({ cost, unpriced }: VersionResults): string {
  if (cost === null) return 'not known';
  return `${unpriced ? 'at least ' : ''}$${cost.toFixed(2)}`;
}

/** What the latest run said of this proposal; '' when none ran on it. */
function proposalScore(proposal: Pick<InstructionProposal, 'at'>, run: TrialRun | null): string {
  if (run?.proposalAt !== proposal.at || run.state !== 'done') return '';
  return trialScore(run);
}

const RESULT_HEADS = ['Version', 'Sessions', 'Files written', 'PRs merged', 'PRs closed', 'Cost'] as const;
const RESULTS_NOTE = 'These are counts, not a mark: a version may have had harder work. Files that a command wrote are not seen.';

/** A permission of the closed list, as far as its words go. */
interface PermissionWords {
  key: keyof AgentProfile['permissions'];
  label: string;
  choices: readonly { value: string | null | boolean; label: string }[];
}

/** The permissions that differ from the folder's, in words. `list` is the closed list of the agent's CLI. */
function permissionsText(agent: Pick<AgentProfile, 'permissions'>, list: readonly PermissionWords[]): string {
  const own = list.flatMap(({ key, label, choices }) => {
    const choice = choices.find((one) => one.value === agent.permissions[key]);
    // The line already says Permissions.
    return choice ? [label === 'Permissions' ? choice.label : `${label}: ${choice.label}`] : [];
  });
  return own.join(', ') || 'the ones of the folder';
}

export { howStarted, memoryWords, costText, proposalScore, permissionsText, RESULT_HEADS, RESULTS_NOTE };
export type { PermissionWords };
