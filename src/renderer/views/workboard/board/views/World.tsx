// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// World.tsx — what is drawn of the board: the frames at the back, the connectors over them, then the rest. It is drawn again
// when what is in sight changes, and when what is chosen or written does.
import { useSyncExternalStore, type ReactElement } from 'react';
import type { BoardElement, ElementWith } from '../../../../../../shared/src/workboard/types';
import { useKit, useUi } from '../kit';
import { ElementView } from './ElementView';
import { Wire, WireHeads } from './Wires';

/** Changes when an end of a connector moves, so that it is drawn again. */
function endsOf(element: ElementWith<'connector'>, boxOf: (id: string) => readonly number[] | undefined): string {
  return [element.props.from, element.props.to].map((end) => ('el' in end ? (boxOf(end.el)?.join(',') ?? '') : '')).join(';');
}

function Layer({ elements }: Readonly<{ elements: readonly BoardElement[] }>): ReactElement {
  const { engine } = useKit();
  const selection = useUi((state) => state.selection);
  const editing = useUi((state) => state.editing);
  const marks = useUi((state) => state.marks);
  const conflict = useUi((state) => state.conflict);
  // Until the user chooses, what was typed stays in sight where it was typed.
  const shown = elements.map((element) => (conflict?.id === element.id ? ({ ...element, props: { ...element.props, ...conflict.mine } } as BoardElement) : element));
  return (
    <>
      {shown.map((element) => (
        <ElementView key={element.id} element={element} rank={engine.doc.rank(element.id)} isSelected={selection.has(element.id)} isEditing={editing?.id === element.id} mark={marks.get(element.id)} />
      ))}
    </>
  );
}

export function World(): ReactElement {
  const { engine } = useKit();
  const elements = useSyncExternalStore(engine.subscribe, engine.mounted);
  const selection = useUi((state) => state.selection);
  const editing = useUi((state) => state.editing);
  const conflict = useUi((state) => state.conflict);
  // One that was deleted while it was written in is still shown, with its words.
  const ghost = conflict && !engine.doc.get(conflict.id) ? [conflict.was] : [];
  const wires = elements.filter((element): element is ElementWith<'connector'> => element.kind === 'connector');
  return (
    <>
      <div className="wb-frames">
        <Layer elements={elements.filter(({ kind }) => kind === 'frame')} />
      </div>
      <svg className="wb-wires" width="1" height="1">
        <WireHeads />
        {wires.map((element) => (
          <Wire key={element.id} element={element} isSelected={selection.has(element.id)} isWriting={editing?.id === element.id} ends={endsOf(element, engine.doc.boxOf)} />
        ))}
      </svg>
      <div className="wb-elements">
        <Layer elements={[...elements, ...ghost].filter(({ kind }) => kind !== 'frame' && kind !== 'connector' && kind !== 'group')} />
      </div>
    </>
  );
}
