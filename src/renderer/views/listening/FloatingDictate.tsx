// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The floating microphone: a small button on the field the user is in, and the
// bar of the dictation it opens. A Chat and a terminal have a button of their
// own (DictateButton.tsx), which opens the same bar.
import * as React from 'react';
import { createPortal } from 'react-dom';
import type { ListeningNow } from '../../../common/ipc/listening-api';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { REACT_OWNED } from '../../ui/overlay-target';
import { useSidebarWindow } from '../sidebar/owner-document';
import { firstClick, hasButtons } from './DictateButton';
import { DictationBar } from './DictationBar';
import { sessionOfField } from './dictation-target';
import { boxOf, buttonPlace, viewOf } from './floating-place';
import type { Box } from './floating-place';
import { FLOAT, focusedField, lookAtFocus } from './focused-field';
import { dictation, toggleDictation } from './until-stop';
import { useListening } from './use-listening';

/** A field moves for many reasons, and says none: it is looked at again and again while the user is in it. */
const LOOK_MS = 250;

const SIDES = ['left', 'top', 'right', 'bottom'] as const;
const isSame = (one: Box | null, other: Box | null): boolean => SIDES.every((side) => one?.[side] === other?.[side]);

/** Where the field is, for as long as it can be seen. */
function useBoxOf(field: Element): Box | null {
  const [box, setBox] = React.useState<Box | null>(() => boxOf(field));
  React.useEffect(() => {
    const view = viewOf(field);
    const look = (): void => {
      // It may be gone, or have a microphone of its own by now.
      lookAtFocus();
      const now = boxOf(field);
      setBox((before) => (isSame(before, now) ? before : now));
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    view.addEventListener('scroll', look, { capture: true, passive: true });
    view.addEventListener('resize', look);
    return () => {
      clearInterval(timer);
      view.removeEventListener('scroll', look, { capture: true });
      view.removeEventListener('resize', look);
    };
  }, [field]);
  return box;
}

function FloatingButton({ field, listening }: Readonly<{ field: Element; listening: ListeningNow }>): React.ReactPortal | null {
  const box = useBoxOf(field);
  if (!box) return null;
  const { ownerDocument: page } = field;
  return createPortal(
    <button
      type="button"
      className={FLOAT}
      aria-label="Dictate in this field"
      title={firstClick(listening) || 'Dictate in this field'}
      // The keys have a way of their own, and a stop here would take the focus from the field.
      tabIndex={-1}
      {...{ [REACT_OWNED]: '' }}
      style={{ ...buttonPlace(box, viewOf(field)) }}
      onClick={() => {
        toggleDictation(field, sessionOfField(field) ?? null);
      }}
    >
      <Icon name="mic" size={13} />
    </button>,
    page.body,
  );
}

export function FloatingDictate(): React.ReactElement | null {
  const listening = useListening();
  const field = useValue(focusedField);
  const now = useValue(dictation);
  // The sidebar comes and goes with a window of its own.
  useSidebarWindow();
  if (now) return <DictationBar now={now} listening={listening} />;
  return field && hasButtons(listening) ? <FloatingButton key="button" field={field} listening={listening} /> : null;
}
