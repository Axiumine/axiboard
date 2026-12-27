// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An Overview while it is composed: the bar, the catalogue and the grid, which scrolls by itself. What is
// composed is in open-edits.ts, and stays there when the page is drawn away.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import type { EditScope, Items } from '../../../../../shared/src/overview/edit';
import type { EditState } from '../../../../../shared/src/overview/edit-store';
import { START_NAMES, titleOf } from '../../../../../shared/src/overview/edit-words';
import type { Placed } from '../../../../../shared/src/overview/types';
import { present } from '../../../../common/present';
import { useOfWidth } from '../use-area';
import { Catalogue } from './Catalogue';
import { ConflictDialog } from './ConflictDialog';
import { EditBar } from './EditBar';
import { EditGrid, slotIn, type Shown } from './EditGrid';
import { setEditInPage } from './leave';
import { closeEdit, enter, isEntered, type OpenEdit } from './open-edits';
import { ScopeDialog } from './ScopeDialog';
import { GAP, ROW, useDrag, usePlaces, type Places } from './use-drag';
import { useEdit, type EditNow } from './use-edit';
import { useEditKeys } from './use-edit-keys';

/** The grid keeps 600 px at least, inside the stage's own space at its sides; the catalogue takes 300. */
const NARROWEST = 600 + 2 * 28;
const BESIDE = NARROWEST + 300;

/** Where the catalogue is: beside the grid, over it when it is asked for, or nowhere, with no room for the grid itself. */
type Room = 'beside' | 'over' | 'narrow';

const roomOf = (width: number): Room => {
  if (width >= BESIDE) return 'beside';
  return width >= NARROWEST ? 'over' : 'narrow';
};

/** Scrolls the grid until a widget is in sight, by where it is going: it may still be on its way. */
function showPlace({ stage, board }: Places, { y, h }: Placed): void {
  const view = present(stage.current, 'stage');
  const top = present(board.current, 'board').getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop + y * ROW;
  const bottom = top + h * ROW - GAP;
  const isOver = top < view.scrollTop + GAP;
  if (!isOver && bottom <= view.scrollTop + view.clientHeight - GAP) return;
  // One higher than the view shows its top.
  const to = isOver ? top - GAP : Math.min(top - GAP, bottom - view.clientHeight + GAP);
  view.scrollTo({ top: to, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** The widget of the last step stays in sight, wherever the others sent it. */
function useLastInSight(places: Places, items: Items, last: EditState['last']): void {
  const shown = useRef(last.turn);
  useEffect(() => {
    if (shown.current === last.turn) return;
    shown.current = last.turn;
    const item = items.find(({ id }) => id === last.id);
    if (item) showPlace(places, item);
  }, [places, items, last]);
}

/** The grid is where the Overview was scrolled to, and the Overview where the grid is left. */
function useSameScroll({ stage }: Places, scrolled: RefObject<number>): void {
  useLayoutEffect(() => {
    const view = present(stage.current, 'stage');
    view.scrollTop = scrolled.current;
    return () => {
      scrolled.current = view.scrollTop;
    };
  }, [stage, scrolled]);
}

/** “Start from”, and how it is done: with the pointer, and with the keys. */
function Start({ edit }: Readonly<{ edit: EditNow }>): ReactElement {
  return (
    <div className="ov-e-start">
      <span id="ov-e-start">Start from</span>
      <span role="group" aria-labelledby="ov-e-start">
        {START_NAMES.map(([from, name]) => (
          <button
            key={from}
            type="button"
            className="ws-ghost ws-ghost--sm"
            onClick={() => {
              edit.start(from);
            }}
          >
            {name}
          </button>
        ))}
      </span>
      <span className="ov-e-hint">Drag to move, by the corner to resize. On a widget the arrows move it, with Shift they resize it, and Delete removes it.</span>
    </div>
  );
}

type DialogsProps = Readonly<{ open: OpenEdit; edit: EditNow; asksScope: boolean; onChosen: (scope: EditScope) => void; onCancel: () => void }>;

function Dialogs({ open, edit, asksScope, onChosen, onCancel }: DialogsProps): ReactElement | null {
  if (asksScope) return <ScopeDialog open={open} edit={edit} onChosen={onChosen} onCancel={onCancel} />;
  return edit.found ? <ConflictDialog onLoad={edit.loadFound} onKeep={edit.keepMine} onClose={edit.closeFound} /> : null;
}

/** The catalogue, and the focus that goes to it and comes back from it. */
function useCatalogue(room: Room) {
  const search = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const isShown = room === 'beside' || (room === 'over' && isOpen);
  const isOver = room === 'over' && isOpen;
  // It was opened by its button, which is where the focus goes back to.
  useEffect(() => {
    if (isOver) search.current?.focus();
  }, [isOver]);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);
  /** Where one starts from: the search, or the button that opens the catalogue. */
  const focus = useCallback(() => {
    (search.current ?? button.current)?.focus();
  }, []);
  const picker =
    room === 'over'
      ? {
          button,
          isOpen,
          onPress: () => {
            setOpen((open) => !open);
          },
        }
      : null;
  return { search, isShown, isOver, close, focus, picker };
}

/** The question which projects it is for: at the start, where Cancel gives up the edit, and then from the bar. */
function useScopeQuestion(open: OpenEdit, edit: EditNow, onStart: () => void) {
  const [isAsked, setAsked] = useState(() => !isEntered(open));
  const from = useRef<Element | null>(null);
  const close = (): void => {
    setAsked(false);
    if (from.current instanceof HTMLElement) from.current.focus();
    else onStart();
  };
  return {
    isAsked,
    ask: () => {
      from.current = document.activeElement;
      setAsked(true);
    },
    onChosen: (scope: EditScope) => {
      enter(open);
      edit.setScope(scope);
      close();
    },
    onCancel: () => {
      if (isEntered(open)) close();
      else closeEdit(open);
    },
  };
}

function NoRoom(): ReactElement {
  return (
    <div className="git-empty-state">
      <div className="git-empty-title">There is no room to edit the Overview</div>
      <div>Make the window wider, or hide the sidebar. What you changed is still here.</div>
    </div>
  );
}

type EditViewProps = Shown &
  Readonly<{
    open: OpenEdit;
    /** How far the Overview was scrolled; it is given back when the edit ends. */
    scrolled: RefObject<number>;
  }>;

export function EditView({ open, scrolled, ...shown }: EditViewProps): ReactElement {
  const places = usePlaces();
  const { editor, stage, board, ghost } = places;
  const edit = useEdit(open);
  const { items, last } = edit;
  const drag = useDrag(places, open.store);
  const room = useOfWidth<Room>(editor, 'beside', roomOf);
  const catalogue = useCatalogue(room);
  const question = useScopeQuestion(open, edit, catalogue.focus);
  const placed = useMemo(() => new Set(items.map(({ id }) => id)), [items]);

  useSameScroll(places, scrolled);
  useLastInSight(places, items, last);
  useLayoutEffect(() => setEditInPage(open, present(editor.current, 'editor')), [open, editor]);
  useEditKeys({ editor, edit, drag, onEscape: catalogue.isOver ? catalogue.close : edit.cancel });

  const onShow = (id: string): void => {
    if (catalogue.isOver) catalogue.close();
    slotIn(board, id)?.focus({ preventScroll: true });
    showPlace(
      places,
      present(
        items.find((one) => one.id === id),
        'widget to show',
      ),
    );
  };
  const isNarrow = room === 'narrow';
  return (
    <div className={`ov-e-editor is-${room}`} ref={editor} role="region" aria-label="Edit overview">
      <EditBar edit={edit} onScope={question.ask} picker={catalogue.picker} isNarrow={isNarrow} />
      {isNarrow ? <NoRoom /> : null}
      <div className="ov-e-main" hidden={isNarrow}>
        {catalogue.isShown ? <Catalogue placed={placed} search={catalogue.search} drag={drag} onAdd={edit.add} onShow={onShow} /> : null}
        <div className="ov-e-stage" ref={stage}>
          <Start edit={edit} />
          <EditGrid {...shown} board={board} items={items} drag={drag} added={last.isNew ? last.id : null} onRemove={edit.remove} onEmptied={catalogue.focus} />
        </div>
      </div>
      <div className="ov-e-ghost" ref={ghost} hidden={drag.held?.how !== 'new'} aria-hidden="true">
        {titleOf(drag.held?.id ?? '')}
      </div>
      <div className="ov-w-hidden" role="status" aria-live="polite">
        <span key={last.turn}>{last.text}</span>
      </div>
      <Dialogs open={open} edit={edit} asksScope={question.isAsked} onChosen={question.onChosen} onCancel={question.onCancel} />
    </div>
  );
}
