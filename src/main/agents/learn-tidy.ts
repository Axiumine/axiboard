// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The question that tidies the memory of an agent: entries to merge or to remove, each shown with what it changes and
// made only when the user says so, one at a time. Pinned entries are not sent and never change.

import { AGENT_MEMORY_TEXT_MAX, type AgentMemory } from '../../../shared/src/agent-knowledge';
import type { AgentCli } from '../../../shared/src/agent-profile';
import type { AgentLearnChange, AgentLearnChoice } from '../../common/ipc/agents-learn-api';
import { fieldsOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { maskSecrets } from './ask-prompt';
import { itemsOf, jsonIn, lineOf } from './learn-answer';
import { agentPlan } from './learn-from-session';
import { TIDY } from './learn-prompts';
import { envelope } from './learn-text';
import type { LearnDeps, LearnOutcome, LearnPlan } from './learn-types';

const MOST = 10;

interface Change {
  type: 'merge' | 'remove';
  entries: AgentMemory[];
  text: string;
  reason: string;
}

/** Where an entry holds: a project, a repository or everywhere. */
const placeOf = ({ projectId, repository }: AgentMemory): string => JSON.stringify([projectId, repository]);

/** Two entries at least, of one place, into a text. */
const canMerge = (entries: readonly AgentMemory[], after: string): boolean => entries.length > 1 && !!after && new Set(entries.map(placeOf)).size === 1;

/** A change of the answer, when it holds: entries that exist, each in one change, and a merge within one place. */
function changeOf(value: unknown, entries: readonly AgentMemory[], taken: Set<string>): Change | null {
  const { type, entries: numbers, text, reason } = fieldsOf(value);
  if (type !== 'merge' && type !== 'remove') return null;
  const named = [...new Set(itemsOf(numbers, MOST))].map((number) => entries[Number(number) - 1]);
  const found = named.filter((entry): entry is AgentMemory => !!entry && !taken.has(entry.id));
  const after = type === 'merge' ? lineOf(text, AGENT_MEMORY_TEXT_MAX) : '';
  if (found.length !== named.length || !found.length) return null;
  if (type === 'merge' && !canMerge(found, after)) return null;
  for (const { id } of found) taken.add(id);
  return { type, entries: found, text: after, reason: lineOf(reason, 200) };
}

/** Makes one change, if what it changes is still as the user was shown it. */
function make(deps: LearnDeps, profileId: string, changes: (Change | null)[], choice: AgentLearnChoice): { profileId: string } {
  const index = choice.kind === 'change' ? choice.index : -1;
  const change = changes[index];
  if (!change) throw new Refusal('This change was made already, or is not one of this answer.');
  const hub = deps.knowledge();
  const current = new Map(hub.memories.list(profileId).map((entry) => [entry.id, entry]));
  if (change.entries.some((entry) => current.get(entry.id)?.updatedAt !== entry.updatedAt)) throw new Refusal('These entries changed since you asked. Tidy up again.');
  const [first, ...rest] = change.type === 'merge' ? change.entries : [undefined, ...change.entries];
  if (first) hub.memories.change(first.id, { text: change.text });
  for (const entry of rest) if (entry) hub.memories.remove(entry.id);
  changes[index] = null;
  hub.changed(profileId);
  return { profileId };
}

const shown = ({ type, entries, text, reason }: Change): AgentLearnChange => ({ type, before: entries.map(({ id, text: was }) => ({ id, text: was })), text, reason });

export function planTidy(deps: LearnDeps, { profileId, cli }: { profileId: string; cli?: AgentCli | undefined }): LearnPlan {
  const { profile, runs } = agentPlan(deps, profileId, cli);
  const entries = deps
    .knowledge()
    .memories.list(profile.id)
    .filter((entry) => entry.state === 'active' && !entry.pinned);
  if (entries.length < 2) throw new Refusal('There is nothing to tidy: fewer than two entries that are not pinned.');
  // A place is a number, so that no id or name of a project goes with the text.
  const places = [...new Set(entries.map(placeOf))];
  const lines = entries.map((entry, index) => `${index + 1}. [place ${places.indexOf(placeOf(entry)) + 1}, ${entry.kind}] ${entry.text}`);
  const { text, masked } = maskSecrets(lines.join('\n'));
  const finish = (answer: string): LearnOutcome => {
    const taken = new Set<string>();
    const changes = itemsOf(jsonIn(answer).changes, MOST).flatMap((value) => changeOf(value, entries, taken) ?? []);
    const left: (Change | null)[] = [...changes];
    return { result: { kind: 'tidy', profileId: profile.id, changes: changes.map(shown) }, apply: (choice) => make(deps, profile.id, left, choice) };
  };
  return { ...TIDY, ...runs, user: envelope('MEMORY', text, () => deps.randomId()), projectId: null, masked, finish };
}
