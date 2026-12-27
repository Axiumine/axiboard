// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session drew on the screen, over everything the user has open
// (src/main/screen/drawings.ts). Its look is Axiboard's and the same every
// time: a drawing cannot be made to look like a window or a message of anyone.
import { tagArea, tagOf, wordsArea, type ShownDrawing } from '../../../common/screen-drawing';
import type { Area } from '../../../main/screen/coordinates';
import type { Mark } from '../../../main/screen/marks';

function Shape({ mark }: Readonly<{ mark: Mark }>) {
  switch (mark.kind) {
    case 'circle':
      return <ellipse className="annotation-line" cx={mark.at.x} cy={mark.at.y} rx={mark.radius.width} ry={mark.radius.height} />;
    case 'box':
      return <rect className="annotation-line annotation-box" x={mark.area.x} y={mark.area.y} width={mark.area.width} height={mark.area.height} rx={6} />;
    case 'arrow':
      return <line className="annotation-line" x1={mark.from.x} y1={mark.from.y} x2={mark.to.x} y2={mark.to.y} markerEnd="url(#annotation-head)" />;
    case 'pointer':
      return (
        <>
          <circle className="annotation-line" cx={mark.at.x} cy={mark.at.y} r={11} />
          <circle className="annotation-dot" cx={mark.at.x} cy={mark.at.y} r={4} />
        </>
      );
    case 'step':
      return (
        <g className="annotation-step">
          <circle cx={mark.at.x} cy={mark.at.y} r={14} />
          <text x={mark.at.x} y={mark.at.y} dy="0.35em">
            {mark.number}
          </text>
        </g>
      );
    case 'label':
      return null;
  }
}

function Words({ mark, about }: Readonly<{ mark: Mark; about: Area }>) {
  const { x, y, width } = wordsArea(mark, about);
  return (
    <p className="annotation-text" style={{ left: x, top: y, maxWidth: width }}>
      {mark.text}
    </p>
  );
}

/** Each part on its own: they do not touch, so nothing is left out and nothing is added where two would meet. */
const outlineOf = ({ x, y, width, height }: Area): string => `M${x} ${y}h${width}v${height}h${-width}z`;
const clipOf = (parts: readonly Area[]): string => `path("${parts.map(outlineOf).join('')}")`;

/** Whatever is drawn is seen in its parts of the screen alone (`within`), where no window of Axiboard is. */
export function Annotations({ drawing }: Readonly<{ drawing: ShownDrawing }>) {
  const { about, within, marks } = drawing;
  if (!within.length) return null;
  const tag = tagOf(drawing);
  const { x, y, width } = tagArea(about, tag);
  // A drawing never changes: another one is another page. So a mark is known by its place in the list.
  const placed = marks.map((mark, place) => ({ mark, id: `mark-${place}` }));
  return (
    <div className="annotations" style={{ clipPath: clipOf(within) }}>
      <svg aria-hidden="true">
        <defs>
          <marker id="annotation-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0 10 5 0 10z" />
          </marker>
        </defs>
        {placed.map(({ mark, id }) => (
          <Shape key={id} mark={mark} />
        ))}
      </svg>
      {placed
        .filter(({ mark }) => mark.text)
        .map(({ mark, id }) => (
          <Words key={id} mark={mark} about={about} />
        ))}
      <p className="annotations-tag" style={{ left: x + width / 2, top: y, maxWidth: width }}>
        {tag}
      </p>
    </div>
  );
}
