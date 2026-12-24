// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phase, the item or the todo that is named by voice, in a plan that was read.

import { entriesOf, type PlanEntry } from '../../manage/plan-undo';
import { refuse } from '../../session-control-messages';
import type { PlanTools } from '../../session-control-tools';
import type { VoiceConversation } from '../conversation';
import type { Found, Thing } from '../find';
import { likeness } from '../names';
import { plain } from '../words';
import { cut, LINE } from './for-model';
import { theOne } from './named';

type Kinds = readonly PlanEntry['kind'][];

/** Who names an entry, and where it is looked for. */
export interface Looking { entries: readonly PlanEntry[]; conversation: VoiceConversation; withChosen: (ref: string) => object }

export function planOf(plans: PlanTools | undefined, projectId: string): PlanEntry[] {
  const plan = plans?.read(projectId) ?? refuse('The plans cannot be read now.');
  return 'error' in plan ? refuse(plan.error) : entriesOf(plan);
}

const isOpen = ({ isDone, isArchived }: PlanEntry): boolean => !isDone && !isArchived;

function whereIs({ kind, phase }: PlanEntry, entries: readonly PlanEntry[]): string {
  if (kind !== 'item') return kind === 'phase' ? 'Phase' : 'Todo';
  return `Item of ${cut(entries.find(({ id }) => id === phase)?.text ?? '', LINE)}`;
}

/** As the user is shown it. What it opens is of no use here: it is chosen, not gone to. */
const thingOf = (entry: PlanEntry, entries: readonly PlanEntry[]): Thing => ({
  kind: entry.kind === 'phase' ? 'phase' : 'todo', id: entry.id, name: cut(entry.text, LINE), where: whereIs(entry, entries), opens: { kind: 'tab', tab: 'plan' },
});

/** The entry a name or a reference is of, or the call ends. Of one that is open and one that is done, the open one is meant. */
export function entryNamed(given: string, kinds: Kinds, { entries, conversation, withChosen }: Looking): PlanEntry {
  const those = entries.filter(({ kind }) => kinds.includes(kind));
  const known = conversation.resolve(given)?.id;
  const byRef = those.find(({ id }) => id === known);
  if (byRef) return byRef;
  const like = (wanted: keyof Found): Thing[] => {
    const all = those.filter(({ text }) => likeness(plain(given), text) === wanted);
    return (all.some(isOpen) ? all.filter(isOpen) : all).map(entry => thingOf(entry, entries));
  };
  const { thing } = theOne({ same: like('same'), part: like('part'), near: like('near') }, { given, conversation, withChosen });
  return those.find(({ id }) => id === thing.id) ?? refuse(`Nothing is called "${given}".`);
}
