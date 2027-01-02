// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Trace view asks the person: what to follow, which way, how far; and the graph it answers with.
import { TRACE_DIRECTIONS } from '@axiboard/shared/knowledge-ask';
import { expandTrace, TRACE_MODES } from '@axiboard/shared/knowledge-model';
import type { KnowledgeSymbol } from '@axiboard/shared/knowledge-model';
import type { Choice, Dialogs } from '../../ui/contract';
import type { TraceAsked, Traced } from './data';

const MODES = TRACE_MODES.map((m) => ({ id: m.id, title: m.label, detail: String(m.hint) }));
const DIRECTIONS = TRACE_DIRECTIONS.map(([id, title]) => ({ id, title }));

interface Chosen {
  readonly title: string;
  readonly choices: readonly Choice[];
  readonly initial: string;
  /** What the choice changes. */
  readonly change: (id: string) => Partial<TraceAsked>;
}

/** Asks one of the choices; nothing changes when the user leaves it. */
async function askOne(dialogs: Dialogs, { change, ...asking }: Chosen): Promise<Partial<TraceAsked>> {
  const id = await dialogs.pick(asking);
  return id === null ? {} : change(id);
}

export const askMode = (dialogs: Dialogs, asked: TraceAsked): Promise<Partial<TraceAsked>> => askOne(dialogs, { title: 'What to follow', choices: MODES, initial: asked.mode, change: (mode) => ({ mode }) });

export const askDirection = (dialogs: Dialogs, asked: TraceAsked): Promise<Partial<TraceAsked>> => askOne(dialogs, { title: 'Direction', choices: DIRECTIONS, initial: asked.direction, change: (direction) => ({ direction }) });

/** How many steps the lists go: 1 to 10, 3 for what is no number. */
export async function askDepth(dialogs: Dialogs, asked: TraceAsked): Promise<Partial<TraceAsked>> {
  const written = await dialogs.prompt({ title: 'Steps', label: '1 to 10', verb: 'set', initial: String(asked.depth) });
  return written === null ? {} : { depth: Math.max(1, Math.min(10, Number(written) || 3)) };
}

const titleOf = (list: readonly { id: string; title: string }[], id: string): string =>
  list
    .filter((one) => one.id === id)
    .map((one) => one.title)
    .join('');

/** What is followed, in one line. */
export function howTraced({ mode, direction, show, depth, tests }: TraceAsked): string {
  const shape = show === 'graph' ? 'graph' : `lists, ${depth} steps`;
  const also = tests ? ' · with the tests' : '';
  return `Follows: ${titleOf(MODES, mode)} · ${titleOf(DIRECTIONS, direction)} · ${shape}${also}`;
}

/**
 * The graph with the next step of a node opened. It stays as it was when the answer is not of one symbol, or when the
 * node was of another trace (`of`): the ids of the nodes are their places, which another trace has too.
 */
export function expanded(was: Traced, of: Traced, nodeId: string, next: KnowledgeSymbol[] | null): Traced {
  if (!next || was.kind !== 'found' || of.kind !== 'found' || was.sides !== of.sides || !was.tree) return was;
  return { ...was, tree: expandTrace(was.tree, nodeId, next) };
}
