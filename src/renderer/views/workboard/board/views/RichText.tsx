// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// RichText.tsx — the words of a note, a shape or a text, drawn from their structure: elements of React, never markup. Its
// paragraphs look the same in the editor (text/schema.ts), by the same classes and attributes.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { Marks, Paragraph, Rich, Run } from '../../../../../../shared/src/workboard/types';
import { fillColor, lineColor } from './colors';

const styleOf = ({ color, hl, size, u, s }: Marks): CSSProperties => ({
  ...(color && { color: lineColor(color) }),
  ...(hl && { backgroundColor: fillColor(hl) }),
  ...(size && { fontSize: size }),
  ...((u === true || s === true) && { textDecoration: [u && 'underline', s && 'line-through'].filter(Boolean).join(' ') }),
});

const WRAPS: readonly (readonly [keyof Marks, 'strong' | 'em' | 'code'])[] = [
  ['code', 'code'],
  ['i', 'em'],
  ['b', 'strong'],
];

function Stretch({ run: [text, marks] }: Readonly<{ run: Run }>): ReactElement {
  let out: ReactNode = text;
  for (const [mark, Tag] of WRAPS) if (marks?.[mark]) out = <Tag>{out}</Tag>;
  if (!marks) return <>{out}</>;
  // A link of the board is not followed by a click, which chooses the element: it is shown as one.
  return (
    <span style={styleOf(marks)} className={marks.link ? 'wb-link' : undefined} title={marks.link}>
      {out}
    </span>
  );
}

function Line({ one: { kind, level = 0, align, done, r } }: Readonly<{ one: Paragraph }>): ReactElement {
  return (
    <p data-kind={kind} data-level={level} data-done={done ? 'true' : undefined} style={align ? { textAlign: align } : undefined}>
      {r.length === 0 ? <br /> : r.map((run, index) => <Stretch key={index} run={run} />)}
    </p>
  );
}

export function RichText({ rich }: Readonly<{ rich: Rich }>): ReactElement {
  return (
    <div className="wb-rich">
      {rich.p.map((one, index) => (
        <Line key={index} one={one} />
      ))}
    </div>
  );
}
