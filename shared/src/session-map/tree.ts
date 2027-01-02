// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trees of the session map: under each session the ones that came from it, the questions it asked, what it made.
import type { MapNode, MapQuestion, MapSession, MapThing } from './types';

interface MapFacts {
  sessions: readonly MapSession[];
  questions: readonly MapQuestion[];
  things: readonly MapThing[];
}

/** One tree: `isLost` when the session it came from is not there any more. */
interface MapRoot {
  node: MapNode;
  isLost: boolean;
}

function under<T>(list: readonly T[], keyOf: (one: T) => string | undefined): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const one of list) {
    const key = keyOf(one);
    if (key === undefined) continue;
    const group = groups.get(key);
    if (group) group.push(one);
    else groups.set(key, [one]);
  }
  return groups;
}

const began = ({ startedAt, at }: MapSession): number => startedAt ?? at ?? 0;

/** When something last moved in a tree. */
const lastOf = ({ owner, children }: MapNode): number => Math.max(owner.at ?? 0, ...children.map(lastOf));

function allOf(node: MapNode): MapNode[] {
  return [node, ...node.children.flatMap(allOf)];
}

/** The trees, the one that moved last first. Sessions that name each other in a circle are cut where the oldest begins. */
function mapRoots({ sessions, questions, things }: MapFacts): MapRoot[] {
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const inOrder = [...sessions].sort((a, b) => began(a) - began(b));
  const born = under(inOrder, ({ from }) => from?.sessionId);
  const asked = under(questions, ({ sessionId }) => sessionId);
  const made = under(things, ({ sessionId }) => sessionId);
  const placed = new Set<string>();
  const grow = (owner: MapSession): MapNode => {
    placed.add(owner.id);
    const sessionsOf = (born.get(owner.id) ?? []).filter(({ id }) => !placed.has(id));
    return {
      kind: 'session',
      id: owner.id,
      owner,
      children: [...sessionsOf.map(grow), ...(asked.get(owner.id) ?? []).map((question): MapNode => ({ kind: 'question', id: question.id, owner, question, children: [] })), ...(made.get(owner.id) ?? []).map((thing): MapNode => ({ kind: 'thing', id: thing.id, owner, thing, children: [] }))],
    };
  };
  const first = inOrder.filter(({ from }) => !from || !byId.has(from.sessionId));
  const roots = first.map((owner) => ({ node: grow(owner), isLost: owner.from !== null }));
  for (const owner of inOrder) if (!placed.has(owner.id)) roots.push({ node: grow(owner), isLost: false });
  return roots.sort((a, b) => lastOf(b.node) - lastOf(a.node));
}

/** A session that came from no other, started none and asked nothing: it has no arrow. */
const isAlone = ({ node, isLost }: MapRoot): boolean => !isLost && node.children.every(({ kind }) => kind === 'thing');

/** The chain of a card: what it came from, up to the first, and all that came from it. */
function chainOf(roots: readonly MapRoot[], id: string): Set<string> {
  const upTo = (node: MapNode): string[] | null => {
    if (node.id === id) return allOf(node).map((one) => one.id);
    for (const child of node.children) {
      const found = upTo(child);
      if (found) return [node.id, ...found];
    }
    return null;
  };
  for (const { node } of roots) {
    const found = upTo(node);
    if (found) return new Set(found);
  }
  return new Set();
}

export { allOf, chainOf, isAlone, mapRoots };
export type { MapFacts, MapRoot };
