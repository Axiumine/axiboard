// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// element-tree.ts — the elements as a tree: by frame and group, front to back, the connectors apart.
import type { BoardElement } from '../../../../../shared/src/workboard/types';

export interface Row {
  element: BoardElement;
  depth: number;
}
export interface Branch {
  title: string | null;
  rows: Row[];
}

function under(all: readonly BoardElement[], parent: BoardElement, depth: number): Row[] {
  const mine = all.filter((one) => (parent.kind === 'group' ? one.parent === parent.id : one.frame === parent.id && one.parent === undefined));
  return [{ element: parent, depth }, ...mine.flatMap((one) => (one.kind === 'group' || one.kind === 'frame' ? under(all, one, depth + 1) : [{ element: one, depth: depth + 1 }]))];
}

/** A group stands where its members are: in their frame. */
function framed(all: readonly BoardElement[]): BoardElement[] {
  return all.map((element) => {
    if (element.kind !== 'group') return element;
    const frame = all.find((one) => one.parent === element.id)?.frame;
    return frame === undefined ? element : { ...element, frame };
  });
}

/** `sorted` is from the back to the front. */
export function tree(sorted: readonly BoardElement[]): Branch[] {
  const all = framed([...sorted].reverse()).filter(({ kind }) => kind !== 'connector');
  const roots = all.filter(({ frame, parent }) => frame === undefined && parent === undefined);
  const rowsOf = (element: BoardElement): Row[] => (element.kind === 'frame' || element.kind === 'group' ? under(all, element, 0) : [{ element, depth: 0 }]);
  const branches: Branch[] = [
    { title: null, rows: roots.filter(({ kind }) => kind === 'frame').flatMap(rowsOf) },
    { title: 'Outside frames', rows: roots.filter(({ kind }) => kind !== 'frame').flatMap(rowsOf) },
    { title: 'Connectors', rows: sorted.filter(({ kind }) => kind === 'connector').map((element) => ({ element, depth: 0 })) },
  ];
  return branches.filter(({ rows }) => rows.length > 0);
}
