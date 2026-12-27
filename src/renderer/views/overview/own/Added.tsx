// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files added to the project: a place to drop more of them, the whole of the card's content, and the latest ones.
import { useState } from 'react';
import type { DragEvent, ReactElement } from 'react';
import { addingText, COPIED_TEXT, dropText } from '../../../../../shared/src/overview/added-files';
import { added, addedRows } from '../../../../../shared/src/overview/widgets/files';
import { softSource } from '../../../../../shared/src/overview/view-state';
import { PICONS } from '../../../ui/icons';
import { Icon } from '../../../ui/Icon';
import { Rows } from '../bodies/Rows';
import { cardFit } from '../fit';
import { gridDeps } from '../grid-deps';
import type { OwnProps } from './index';

/** Of the place for files, and in a card too low for its second line; and the space under it. overview.css has them too. */
const DROP_HEIGHT = 48;
const LOW_DROP_HEIGHT = 28;
const GAP = 6;

const hasFiles = ({ dataTransfer }: DragEvent): boolean => dataTransfer.types.includes('Files');

/** Where the dropped files are on this computer. What is dragged from a page is in no file. */
const pathsOf = ({ dataTransfer }: DragEvent): string[] =>
  [...dataTransfer.files]
    .map((file) => {
      try {
        return window.api.getPathForFile(file);
      } catch {
        return '';
      }
    })
    .filter(Boolean);

/** Nothing else in the page hears a drag of files over it. */
const heard =
  (handle: (event: DragEvent) => void) =>
  (event: DragEvent): void => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    handle(event);
  };

/** Whether files are over it, with what the element listens to for it. */
function useDrop(canDrop: boolean, onPaths: (paths: string[]) => void) {
  const [isOver, setIsOver] = useState(false);
  return {
    isOver: isOver && canDrop,
    listeners: {
      onDragEnter: heard(() => {
        setIsOver(true);
      }),
      onDragOver: heard((event) => {
        event.dataTransfer.dropEffect = canDrop ? 'copy' : 'none';
      }),
      onDragLeave: heard(({ currentTarget, relatedTarget }) => {
        if (!(relatedTarget instanceof Node && currentTarget.contains(relatedTarget))) setIsOver(false);
      }),
      onDrop: heard((event) => {
        setIsOver(false);
        const paths = pathsOf(event);
        if (canDrop && paths.length) onPaths(paths);
      }),
    },
  };
}

type PlaceProps = Readonly<{ total: number; adding: number; isOver: boolean; isLow: boolean }>;

const Place = ({ total, adding, isOver, isLow }: PlaceProps): ReactElement => (
  <div className={['ov-w-drop', isLow && 'is-low', isOver && 'is-over', adding > 0 && 'is-running'].filter(Boolean).join(' ')} role="status">
    <span className="ov-w-mark" aria-hidden="true">
      <Icon svg={PICONS.plus(14)} />
    </span>
    <span className="ov-w-words">
      <span className="ov-w-text">{adding ? addingText(adding) : dropText(total)}</span>
      {isLow ? null : <span className="ov-w-under">{COPIED_TEXT}</span>}
    </span>
  </div>
);

export function Added({ project, sources, now, room, onAction }: OwnProps): ReactElement {
  const [adding, setAdding] = useState(0);
  const { isOver, listeners } = useDrop(!adding, (paths) => {
    setAdding(paths.length);
    void gridDeps.addFiles(project, paths).then(() => {
      setAdding(0);
    });
  });
  const source = softSource({ sources, now }, 'added') ?? { files: [], total: 0 };
  const isLow = room < DROP_HEIGHT;
  const left = room - (isLow ? LOW_DROP_HEIGHT : DROP_HEIGHT) - GAP;
  const hasRows = source.total > 0 && left >= cardFit.heights.row;
  return (
    <div className="ov-w-added" {...listeners}>
      <Place total={source.total} adding={adding} isOver={isOver} isLow={isLow} />
      {hasRows ? <Rows body={{ kind: 'rows', rows: addedRows(source, now) }} height={left} title={added.title} total={source.total} isLeast={false} opens={{ op: 'open-tab', tab: 'files' }} onAction={onAction} /> : null}
    </div>
  );
}
