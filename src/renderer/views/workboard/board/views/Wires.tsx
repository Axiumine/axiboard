// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Wires.tsx — the connectors, all on one SVG layer under the elements: for each its way, a wider one to take it by, and its
// label. The way is written again by engine/nodes.ts while an end is dragged.
import { memo, useCallback, type ReactElement } from 'react';
import type { Box, Cap, ElementWith, Line, PropsOf } from '../../../../../../shared/src/workboard/types';
import { pointAlong, wirePath, wireText } from '../../../../../../shared/src/workboard/wires';
import { useKit } from '../kit';
import { lineColor } from './colors';

const HEADS: Readonly<Record<Exclude<Cap, 'none'>, ReactElement>> = {
  arrow: <path d="M1 1L9 5L1 9" fill="none" stroke="context-stroke" strokeWidth="1.6" />,
  triangle: <path d="M0 0L10 5L0 10z" fill="context-stroke" />,
  circle: <circle cx="6" cy="5" r="3.5" fill="context-stroke" />,
  diamond: <path d="M0 5L5 1L10 5L5 9z" fill="context-stroke" />,
  bar: <path d="M9 0V10" stroke="context-stroke" strokeWidth="2" />,
};

/** The heads that the ends of the connectors take, once for the board. */
export function WireHeads(): ReactElement {
  return (
    <defs>
      {Object.entries(HEADS).map(([name, shape]) => (
        <marker key={name} id={`wb-cap-${name}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          {shape}
        </marker>
      ))}
    </defs>
  );
}

const capUrl = (cap: Cap): string | undefined => (cap === 'none' ? undefined : `url(#wb-cap-${cap})`);
const DASHES = { dashed: '6 5', dotted: '2 4' } as const;
const strokeOf = ({ color, width, dash }: Line) => ({ stroke: color === 'gray' ? 'var(--wb-faint)' : lineColor(color), strokeWidth: width, strokeDasharray: dash ? DASHES[dash] : undefined });

function Label({ text, at: [x, y] }: Readonly<{ text: string; at: readonly [number, number] }>): ReactElement {
  const width = text.length * 6.6 + 14;
  return (
    <g className="wb-label" transform={`translate(${x} ${y})`}>
      <rect x={-width / 2} y={-10} width={width} height={20} rx={5} />
      <text y={4}>{text}</text>
    </g>
  );
}

export function WirePath({ props, boxOf, isWriting = false }: Readonly<{ props: PropsOf['connector']; boxOf: (id: string) => Box | undefined; isWriting?: boolean }>): ReactElement | null {
  const path = wirePath(props, boxOf);
  if (!path) return null;
  const d = wireText(path);
  const { label, start, end, line } = props;
  return (
    <>
      <path className="wb-grip" d={d} />
      <path className="wb-way" d={d} style={strokeOf(line)} markerStart={capUrl(start)} markerEnd={capUrl(end)} />
      {label?.text && !isWriting ? <Label text={label.text} at={pointAlong(path, label.at)} /> : null}
    </>
  );
}

interface WireProps {
  element: ElementWith<'connector'>;
  isSelected: boolean;
  isWriting: boolean;
  /** Where its ends are: it is drawn again when they move. */
  ends: string;
}

export const Wire = memo(function Wire({ element, isSelected, isWriting }: Readonly<WireProps>): ReactElement | null {
  const { engine } = useKit();
  const { id } = element;
  const register = useCallback(
    (node: SVGGElement | null) => {
      if (node) engine.nodes.wires.set(id, node);
      else engine.nodes.wires.delete(id);
    },
    [engine, id],
  );
  if (element.hidden) return null;
  return (
    <g ref={register} id={`wb-el-${id}`} className={`wb-wire${isSelected ? ' is-selected' : ''}`} data-id={id}>
      <WirePath props={element.props} boxOf={engine.nodes.boxOf} isWriting={isWriting} />
    </g>
  );
});
