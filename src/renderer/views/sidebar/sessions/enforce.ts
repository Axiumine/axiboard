// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The classes of a few elements are put right when the list is drawn: other scripts toggle them by
// hand between renders (`active`, `collapsed`, the state classes), and a render gave the elements the
// classes of its data whatever they had (as the old DOM-patching render did); React alone leaves a DOM that already
// differs from its last props as it is.
import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

/**
 * A ref for an element whose class is `className` after a draw (unless `skip`: a row left as it was).
 * With a `generation` (the number of the render that made the data), only a new render of the data
 * puts it right: a draw caused by the tree's own state (a collapse) leaves the classes other scripts
 * set since, as the toggle of a class by hand did. Without one, every draw does.
 */
export function useEnforcedClass<T extends HTMLElement>(className: string, skip = false, generation?: number): RefObject<T | null> {
  const ref = useRef<T>(null);
  useLayoutEffect(
    () => {
      const el = ref.current;
      if (!skip && el && el.className !== className) el.className = className;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- without a generation, every draw sets the class
    generation === undefined ? undefined : [generation, skip],
  );
  return ref;
}
