// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ElementView.tsx — an element on the board: its place, its colour and its name; what is inside is contents.tsx.
import { memo, useCallback, type CSSProperties, type ReactElement } from 'react';
import type { BoardElement } from '../../../../../../shared/src/workboard/types';
import { useKit } from '../kit';
import { placeNode } from '../engine/nodes';
import { spokenName } from '../model/names';
import { Icon } from '../../ui/icons';
import { fillColor } from './colors';
import { Contents } from './contents';

function colorsOf(element: BoardElement): CSSProperties {
  if (element.kind === 'sticky') return { background: fillColor(element.props.color) };
  if (element.kind === 'frame' && element.props.fill !== 'none') return { background: `color-mix(in srgb, ${fillColor(element.props.fill)} 45%, transparent)` };
  return {};
}

export interface ElementViewProps {
  element: BoardElement;
  rank: number;
  isSelected: boolean;
  isEditing: boolean;
  /** The name of the agent that has just made or changed it. */
  mark: string | undefined;
}

export const ElementView = memo(function ElementView({ element, rank, isSelected, isEditing, mark }: ElementViewProps): ReactElement {
  const { engine } = useKit();
  const { id, kind, hidden, lock, rot } = element;
  // The node is placed here and by what drags it (engine/nodes.ts), which React does not know of.
  const register = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) {
        engine.nodes.elements.delete(id);
        return;
      }
      engine.nodes.elements.set(id, node);
      placeNode(node, engine.nodes.boxOf(id) ?? element.box, rot);
    },
    [engine, id, element.box, rot],
  );
  if (hidden) return <></>;
  // A text with no width of its own is as wide as its words: they are not wrapped.
  const auto = element.kind === 'text' && element.props.auto ? ' is-auto' : '';
  const classes = `wb-el wb-${kind}${auto}${isSelected ? ' is-selected' : ''}${isEditing ? ' is-writing' : ''}${mark === undefined ? '' : ' is-new'}`;
  return (
    <div ref={register} id={`wb-el-${id}`} className={classes} data-id={id} role="group" aria-label={spokenName(element, engine.doc.get)} style={{ zIndex: rank + 1, ...colorsOf(element) }}>
      <Contents element={element} isEditing={isEditing} isSelected={isSelected} />
      {lock ? (
        <span className="wb-lock">
          <Icon name="lock" size={12} />
        </span>
      ) : null}
    </div>
  );
});
