// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// connector.ts — a connector made by who has no hand to draw it: between two elements, with an arrow at its end, and the box
// around the way it takes.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { aroundPoints, roundedBox } from '../geometry';
import type { Box, ElementOf, PropsOf } from '../types';
import { wirePath, type BoxOf } from '../wires';

type Wire = PropsOf['connector'];

/** The box around a connector; null when one of its ends is on nothing. */
function wireBox(wire: Wire, boxOf: BoxOf): Box | null {
  const path = wirePath(wire, boxOf);
  const box = path && aroundPoints(path.points);
  return box ? roundedBox(box) : null;
}

interface Link {
  id: string;
  z: string;
  from: string;
  to: string;
  label?: string | undefined;
  route?: Wire['route'] | undefined;
  color?: string | undefined;
}

function newConnector({ id, z, from, to, label, route = 'elbow', color = 'ink' }: Link, boxOf: BoxOf): ElementOf<'connector'> {
  const props: Wire = {
    from: { el: from, anchor: 'auto' },
    to: { el: to, anchor: 'auto' },
    route,
    start: 'none',
    end: 'arrow',
    line: { color, width: 2 },
    ...(label && { label: { text: label, at: 0.5 } }),
  };
  return { id, kind: 'connector', box: wireBox(props, boxOf) ?? [0, 0, 0, 0], z, props };
}

export type { Link };
export { newConnector, wireBox };
