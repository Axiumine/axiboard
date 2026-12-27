// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads of a project: the sessions that sessions started, each after the one that started it. The squad with the
// latest work comes first, and so do the sessions one of them started: the order of “Launched by” in the lists.
//
// A session stands at the head of its own when the one that started it is not in the list: it is in another project, or
// archived, or gone, or it is an app outside Axiboard. Two that started each other, which only a mended database could
// say, are a squad too.
import type { ListedRow } from './listed-sessions';

export interface Squads {
  members: { row: ListedRow; depth: number }[];
  count: number;
}

interface Kin {
  rows: ReadonlyMap<string, ListedRow>;
  childrenOf: ReadonlyMap<string, ListedRow[]>;
}

const parentIn = (rows: Kin['rows'], { id, launchedBy }: ListedRow): ListedRow | undefined => (launchedBy && launchedBy !== id ? rows.get(launchedBy) : undefined);

const byLatest = (a: { at: number | null }, b: { at: number | null }): number => (b.at ?? 0) - (a.at ?? 0);

function kinOf(listed: readonly ListedRow[]): Kin {
  const rows = new Map(listed.map((row) => [row.id, row]));
  const childrenOf = new Map<string, ListedRow[]>();
  for (const row of listed) {
    const parent = parentIn(rows, row);
    if (!parent) continue;
    const children = childrenOf.get(parent.id);
    if (children) children.push(row);
    else childrenOf.set(parent.id, [row]);
  }
  for (const children of childrenOf.values()) children.sort(byLatest);
  return { rows, childrenOf };
}

/** The sessions under this one, itself first. No calls inside calls: one can start the next for as long as it likes. */
function squadOf(head: ListedRow, { childrenOf }: Kin, seen: Set<string>): Squads['members'] {
  const members: Squads['members'] = [];
  const next = [{ row: head, depth: 0 }];
  for (let one = next.pop(); one; one = next.pop()) {
    const { row, depth } = one;
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    members.push(one);
    next.push(...(childrenOf.get(row.id) ?? []).map((child) => ({ row: child, depth: depth + 1 })).reverse());
  }
  return members;
}

/** The first of those over this session, or one of the circle they are in. */
function headOver(row: ListedRow, { rows }: Kin): ListedRow {
  const passed = new Set<string>();
  let head = row;
  for (let parent = parentIn(rows, head); parent && !passed.has(parent.id); parent = parentIn(rows, head)) {
    passed.add(head.id);
    head = parent;
  }
  return head;
}

export function squadsIn(listed: readonly ListedRow[]): Squads {
  const kin = kinOf(listed);
  const seen = new Set<string>();
  const squads: { members: Squads['members']; latest: number }[] = [];
  for (const row of listed) {
    const isMember = !!row.launchedBy || kin.childrenOf.has(row.id);
    if (!isMember || seen.has(row.id)) continue;
    const members = squadOf(headOver(row, kin), kin, seen);
    squads.push({ members, latest: Math.max(...members.map((one) => one.row.at ?? 0)) });
  }
  squads.sort((a, b) => b.latest - a.latest);
  return { members: squads.flatMap(({ members }) => members), count: squads.length };
}
