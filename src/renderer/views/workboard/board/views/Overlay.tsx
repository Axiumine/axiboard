// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Overlay.tsx — what is over the board and not part of it: the frame of what is chosen and its handles, the dots that a
// connector is drawn from, guides, the marquee, what is being drawn, and the names of agents. It is in the coordinates of
// the board; what must keep its size on the screen reads the zoom (--wb-zoom).
import { useSyncExternalStore, type ReactElement } from 'react';
import { around, listed } from '../../../../../../shared/src/workboard/geometry';
import type { BoardElement, Box, ElementWith } from '../../../../../../shared/src/workboard/types';
import { pointAlong, wireEnds, wirePath } from '../../../../../../shared/src/workboard/wires';
import { Icon } from '../../ui/icons';
import { useKit, useUi } from '../kit';
import { LabelInput } from '../text/TitleInput';
import { WireHeads, WirePath } from './Wires';

const HANDLES = [
  ['nw', 0, 0],
  ['n', 0.5, 0],
  ['ne', 1, 0],
  ['e', 1, 0.5],
  ['se', 1, 1],
  ['s', 0.5, 1],
  ['sw', 0, 1],
  ['w', 0, 0.5],
] as const;
const ANCHORS = [
  ['n', 0.5, 0, 0, -1],
  ['e', 1, 0.5, 1, 0],
  ['s', 0.5, 1, 0, 1],
  ['w', 0, 0.5, -1, 0],
] as const;

const at = (x: number, y: number) => ({ left: x, top: y });
const boxStyle = ([x, y, width, height]: Box) => ({ left: x, top: y, width, height });

function Handles({ box: [x, y, w, h] }: Readonly<{ box: Box }>): ReactElement {
  return (
    <>
      {HANDLES.map(([name, across, down]) => (
        <i key={name} className={`wb-handle wb-handle-${name}`} data-handle={name} style={at(x + w * across, y + h * down)} />
      ))}
    </>
  );
}

function Anchors({ box: [x, y, w, h] }: Readonly<{ box: Box }>): ReactElement {
  return (
    <>
      {ANCHORS.map(([side, across, down, dx, dy]) => (
        <i key={side} className="wb-anchor" data-anchor={side} title="Drag to connect" style={{ left: `calc(${x + w * across}px + ${dx * 16}px / var(--wb-zoom))`, top: `calc(${y + h * down}px + ${dy * 16}px / var(--wb-zoom))` }} />
      ))}
    </>
  );
}

function Ends({ wire }: Readonly<{ wire: ElementWith<'connector'> }>): ReactElement | null {
  const { engine } = useKit();
  const ends = wireEnds(wire.props, engine.nodes.boxOf);
  if (!ends || wire.lock) return null;
  return (
    <>
      <i className="wb-end" data-end="from" style={at(...ends.from.point)} />
      <i className="wb-end" data-end="to" style={at(...ends.to.point)} />
    </>
  );
}

function Chosen({ elements }: Readonly<{ elements: readonly BoardElement[] }>): ReactElement | null {
  const { engine } = useKit();
  const isEditing = useUi((state) => state.editing !== null);
  // A drag writes new guides at each step: the frame follows what is dragged.
  useUi((state) => state.guides);
  const [one, more] = elements;
  if (!one || isEditing) return null;
  if (one.kind === 'connector' && !more) return <Ends wire={one} />;
  const box = around(elements.flatMap((element) => listed(element.kind === 'connector' ? engine.doc.boxOf(element.id) : engine.nodes.boxOf(element.id))));
  if (!box) return null;
  const isFixed = elements.every(({ lock }) => lock);
  return <Frame box={box} isMany={more !== undefined} isFixed={isFixed} hasAnchors={!isFixed && !more && one.kind !== 'frame'} />;
}

function Frame({ box, isMany, isFixed, hasAnchors }: Readonly<{ box: Box; isMany: boolean; isFixed: boolean; hasAnchors: boolean }>): ReactElement {
  return (
    <>
      <div className={`wb-chosen${isMany ? ' is-many' : ''}`} style={boxStyle(box)} />
      {isFixed ? null : <Handles box={box} />}
      {hasAnchors ? <Anchors box={box} /> : null}
    </>
  );
}

function Guides(): ReactElement {
  const { engine } = useKit();
  const guides = useUi((state) => state.guides);
  const [x, y, w, h] = engine.seen();
  return (
    <>
      {guides.map(({ axis, at: place }) => (
        <i key={`${axis}${place}`} className={`wb-guide wb-guide-${axis}`} style={axis === 'x' ? { left: place, top: y, height: h } : { top: place, left: x, width: w }} />
      ))}
    </>
  );
}

function Drawn(): ReactElement {
  const { engine } = useKit();
  const marquee = useUi((state) => state.marquee);
  const draft = useUi((state) => state.draft);
  return (
    <>
      {marquee ? <div className="wb-marquee" style={boxStyle(marquee)} /> : null}
      {draft?.box ? <div className="wb-draft" style={boxStyle(draft.box)} /> : null}
      {draft?.wire ? (
        <svg className="wb-wires" width="1" height="1">
          <WireHeads />
          <g className="wb-wire">
            <WirePath props={draft.wire} boxOf={engine.nodes.boxOf} />
          </g>
        </svg>
      ) : null}
    </>
  );
}

/** One name for each agent, over the first of what it has just made. */
function Names(): ReactElement {
  const { engine } = useKit();
  const marks = useUi((state) => state.marks);
  const firsts = new Map([...marks].map(([id, who]) => [who, id] as const).reverse());
  return (
    <>
      {[...firsts].map(([who, id]) => {
        const box = engine.doc.boxOf(id);
        return box ? (
          <span key={who} className="wb-who" style={at(box[0], box[1])}>
            <Icon name="bot" size={12} />
            {who}
          </span>
        ) : null;
      })}
    </>
  );
}

function Label(): ReactElement | null {
  const { engine } = useKit();
  const editing = useUi((state) => state.editing);
  const wire = editing?.what === 'label' ? engine.doc.get(editing.id) : undefined;
  if (wire?.kind !== 'connector') return null;
  const path = wirePath(wire.props, engine.nodes.boxOf);
  if (!path) return null;
  const [x, y] = pointAlong(path, wire.props.label?.at ?? 0.5);
  return (
    <div className="wb-label-field" style={at(x, y)}>
      <LabelInput id={wire.id} />
    </div>
  );
}

export function Overlay(): ReactElement {
  const { engine } = useKit();
  // Drawn again when the board changes, as what is chosen may have moved.
  useSyncExternalStore(engine.subscribe, engine.mounted);
  const selection = useUi((state) => state.selection);
  const chosen = [...selection].flatMap((id) => engine.doc.get(id) ?? []);
  return (
    <>
      <Guides />
      <Drawn />
      <Chosen elements={chosen} />
      <Names />
      <Label />
    </>
  );
}
