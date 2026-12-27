// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useState, type RefObject } from 'react';
import { BackHandler, type ScrollViewInstance, type ViewInstance } from 'react-native';

import { useSwipeTabsGesture } from '@/components/project/SwipeTabs';
import type { GridPitch } from '@axiboard/shared/overview/edit-drag';
import type { EditStore } from '@axiboard/shared/overview/edit-store';
import { useStillPage } from './computer';
import { GridDrag, type Held } from './drag';
import type { Viewport } from './sight';

type GridParts = {
  store: EditStore;
  pitch: GridPitch;
  /** What scrolls, what it is in, and what part of it is in sight. */
  scroll: RefObject<ScrollViewInstance | null>;
  frame: RefObject<ViewInstance | null>;
  view: RefObject<Viewport>;
};

/** The drag of the grid's widgets, and the one that is held. Android's back button, or Escape, puts it back. */
export function useGridDrag({ store, pitch, scroll, frame, view }: GridParts): { drag: GridDrag; held: Held | null } {
  const [held, setHeld] = useState<Held | null>(null);
  const swipe = useSwipeTabsGesture();
  const [drag] = useState(() => new GridDrag(swipe));
  useEffect(() => {
    drag.connect({
      grid: () => {
        const { edit, isSaving } = store.state();
        return isSaving ? null : { items: edit.items, pitch, view: view.current };
      },
      measureTop: (done) => {
        frame.current?.measureInWindow((_x, y) => done(y));
      },
      scrollTo: (offset) => {
        scroll.current?.scrollTo({ y: offset, animated: false });
      },
      onHeld: setHeld,
      onDrop: (id, to) => store.drop(id, to),
    });
  }, [drag, store, pitch, scroll, frame, view]);
  const isHeld = held !== null;
  useStillPage(isHeld);
  useEffect(() => {
    if (!isHeld) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => drag.end(false));
    return () => subscription.remove();
  }, [drag, isHeld]);
  // The grid can go while something is held: the phone is folded.
  useEffect(
    () => () => {
      drag.end(false);
    },
    [drag],
  );
  return { drag, held };
}
