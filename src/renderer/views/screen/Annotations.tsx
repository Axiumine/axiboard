// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session drew on the screen, over everything the user has open
// (src/main/screen/drawings.ts). Its look is Axiboard's and the same every
// time: a drawing cannot be made to look like a window or a message of anyone.
import type { ShownDrawing } from '../../../common/screen-drawing';
import type { Point } from '../../../main/screen/coordinates';
import type { Mark } from '../../../main/screen/marks';

// The widest and the tallest words can be (annotations.css), with a margin.
const WORDS = { width: 480, height: 40, margin: 8 };

function Shape({ mark }: Readonly<{ mark: Mark }>) {
  switch (mark.kind) {
    case 'circle': return <ellipse className="annotation-line" cx={mark.at.x} cy={mark.at.y} rx={mark.radius.width} ry={mark.radius.height} />;
    case 'box': return <rect className="annotation-line annotation-box" x={mark.area.x} y={mark.area.y} width={mark.area.width} height={mark.area.height} rx={6} />;
    case 'arrow': return <line className="annotation-line" x1={mark.from.x} y1={mark.from.y} x2={mark.to.x} y2={mark.to.y} markerEnd="url(#annotation-head)" />;
    case 'pointer': return (
      <>
        <circle className="annotation-line" cx={mark.at.x} cy={mark.at.y} r={11} />
        <circle className="annotation-dot" cx={mark.at.x} cy={mark.at.y} r={4} />
      </>
    );
    case 'step': return (
      <g className="annotation-step">
        <circle cx={mark.at.x} cy={mark.at.y} r={14} />
        <text x={mark.at.x} y={mark.at.y} dy="0.35em">{mark.number}</text>
      </g>
    );
    case 'label': return null;
  }
}

/** Where the words of a mark begin: beside its shape, never on it. */
function besideOf(mark: Mark): Point {
  switch (mark.kind) {
    case 'circle': return { x: mark.at.x, y: mark.at.y + mark.radius.height + 8 };
    case 'box': return { x: mark.area.x, y: mark.area.y + mark.area.height + 8 };
    case 'arrow': return { x: mark.from.x, y: mark.from.y + 8 };
    case 'pointer': return { x: mark.at.x + 16, y: mark.at.y + 8 };
    case 'step': return { x: mark.at.x + 20, y: mark.at.y - 12 };
    case 'label': return mark.at;
  }
}

function Words({ mark }: Readonly<{ mark: Mark }>) {
  const { x, y } = besideOf(mark);
  const left = Math.max(WORDS.margin, Math.min(x, window.innerWidth - WORDS.width));
  const top = Math.max(WORDS.margin, Math.min(y, window.innerHeight - WORDS.height));
  return <p className="annotation-text" style={{ left, top }}>{mark.text}</p>;
}

export function Annotations({ drawing: { by, keys, marks } }: Readonly<{ drawing: ShownDrawing }>) {
  // A drawing never changes: another one is another page. So a mark is known by its place in the list.
  const placed = marks.map((mark, place) => ({ mark, id: `mark-${place}` }));
  return (
    <>
      <svg className="annotations" aria-hidden="true">
        <defs>
          <marker id="annotation-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 10 5 0 10z" /></marker>
        </defs>
        {placed.map(({ mark, id }) => <Shape key={id} mark={mark} />)}
      </svg>
      {placed.filter(({ mark }) => mark.text).map(({ mark, id }) => <Words key={id} mark={mark} />)}
      <p className="annotations-tag">Drawn by Axiboard for {by}{keys && ` · ${keys} takes it away`}</p>
    </>
  );
}
