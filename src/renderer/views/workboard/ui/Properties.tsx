// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Properties.tsx — where the chosen elements are and how they look.
import { useSyncExternalStore, type ReactElement } from 'react';
import { around } from '../../../../../shared/src/workboard/geometry';
import { LIMITS } from '../../../../../shared/src/workboard/limits';
import type { BoardElement, Box } from '../../../../../shared/src/workboard/types';
import { boxOps, setLock } from '../board/commands/edit';
import { useKit, useUi } from '../board/kit';
import { iconOf, titleOf } from '../board/model/names';
import { Icon } from './icons';
import { Panel } from './Panel';
import { KindProperties } from './properties-kinds';
import { NumberField } from './properties-parts';

const FIELDS = ['X', 'Y', 'W', 'H'] as const;

function Measures({ element, isOne }: Readonly<{ element: BoardElement; isOne: boolean }>): ReactElement {
  const kit = useKit();
  const box = element.box;
  const set = (at: number, value: number): void => {
    const least = at > 1 ? LIMITS.smallest : -LIMITS.reach;
    const next = box.map((one, index) => (index === at ? Math.max(least, value) : one)) as unknown as Box;
    kit.store.commit(boxOps(kit, new Map([[element.id, next]])));
  };
  return (
    <div className="wb-measures">
      {FIELDS.map((name, at) => (
        <NumberField key={name} name={name} value={box[at] ?? 0} disabled={!isOne || element.lock === true} set={(value) => set(at, value)} />
      ))}
    </div>
  );
}

function Description({ element }: Readonly<{ element: BoardElement }>): ReactElement {
  const kit = useKit();
  return (
    <>
      <h4>Description</h4>
      <textarea
        key={element.ver}
        rows={3}
        defaultValue={element.alt ?? ''}
        aria-label="Description of the picture"
        onBlur={(event) => {
          const alt = event.target.value.trim().slice(0, 2000);
          if (alt !== (element.alt ?? '')) kit.store.commit([{ op: 'patch', id: element.id, set: { alt: alt || null }, ver: element.ver }]);
        }}
      />
    </>
  );
}

function Body({ elements }: Readonly<{ elements: readonly BoardElement[] }>): ReactElement {
  const kit = useKit();
  const [element, more] = elements;
  if (!element) return <p className="wb-faint">Select something on the board.</p>;
  const isOne = !more;
  const box = around(elements.map((one) => one.box));
  const shown = isOne || !box ? element : { ...element, box };
  return (
    <>
      <p className="wb-panel-name">
        <Icon name={isOne ? iconOf(element) : 'layers'} size={14} />
        <span>{isOne ? titleOf(element, kit.store.doc.get) : `${elements.length} elements`}</span>
      </p>
      {element.kind === 'connector' && isOne ? null : <Measures element={shown} isOne={isOne} />}
      <KindProperties element={element} />
      {element.kind === 'image' && isOne ? <Description element={element} /> : null}
      <Footer elements={elements} />
    </>
  );
}

function Footer({ elements }: Readonly<{ elements: readonly BoardElement[] }>): ReactElement {
  const kit = useKit();
  const [element, more] = elements;
  return (
    <>
      <label className="wb-check">
        <input type="checkbox" checked={elements.every(({ lock }) => lock)} onChange={(event) => setLock(kit, event.target.checked)} />
        Locked: agents cannot change it
      </label>
      {element && !more ? (
        <p className="wb-faint">
          Added by {element.by.name || 'you'} · version {element.ver}
        </p>
      ) : null}
    </>
  );
}

export function Properties(): ReactElement {
  const kit = useKit();
  useSyncExternalStore(kit.engine.subscribe, kit.engine.mounted);
  const selection = useUi((state) => state.selection);
  const elements = [...selection].flatMap((id) => kit.store.doc.get(id) ?? []);
  return (
    <Panel title="Properties" side="right" onClose={() => kit.ui.setState({ right: null })}>
      <Body elements={elements} />
    </Panel>
  );
}
