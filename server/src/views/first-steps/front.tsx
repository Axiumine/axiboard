// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens the first steps by themselves at the first start, once: who sees them is the engine's to say
// (src/main/onboarding.ts). Going anywhere else closes them, as the desktop's window over the app is closed to go on.
// Quitting with them open leaves them for the next start. A second window never opens them by itself.
import { useEffect, useRef } from 'react';
import type { FrontProps } from '../../ui/contract';
import { useShell } from '../../ui/hooks';

const VIEW = 'first-steps.steps';

/** On the place the start opened them at, so that leaving it is told from opening them again from Settings. */
const AT_START = { first: 'start' };

export function FirstStepsFront({ target }: Pick<FrontProps, 'target'>): null {
  const { link, navigation } = useShell();
  const atStart = target.focusOn?.['first'] === AT_START.first;
  const shown = useRef(false);
  useEffect(() => {
    if (link.second) return;
    link.computer('get-first-steps').then(
      (steps) => {
        if (steps === 'all') navigation.open(VIEW, { focusOn: AT_START });
      },
      // An engine that does not say shows nothing.
      () => undefined,
    );
  }, [link, navigation]);
  useEffect(() => {
    if (atStart) shown.current = true;
    else if (shown.current) {
      shown.current = false;
      link.computer('end-first-steps').catch(() => undefined);
    }
  }, [atStart, link]);
  return null;
}
