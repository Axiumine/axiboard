// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star, without its looks: the desktop's own prompt (@axiboard/shared/star-prompt), which counts
// the time of use a minute at a time while the terminal has not lost the focus and asks GitHub about the account only once
// the box is due. What it keeps is in this terminal's preferences.
import { StarPrompt, starState, type StarState } from '@axiboard/shared/star-prompt';
import { useBlur, useFocus } from '@opentui/react';
import { useContext, useRef, useState } from 'react';
import { useEvery } from '../../ui/every';
import { useShell } from '../../ui/hooks';
import { PreferencesContext, preference } from '../../ui/preferences';

export const STAR_STEP_MS = 60_000;

export const STAR_BOX = preference<StarState>('starBox', starState(null), starState);

interface Star {
  /** The box shows. */
  readonly due: boolean;
  /** The star was asked for: not again for a month, or never when there is no account to tell. */
  readonly starred: () => void;
  /** The box's ×: not for a month. */
  readonly close: () => void;
}

/** Whether the terminal has lost the focus: the time then is not time of use. */
function useAway(): () => boolean {
  const away = useRef(false);
  useBlur(() => {
    away.current = true;
  });
  useFocus(() => {
    away.current = false;
  });
  return () => away.current;
}

export function useStar(): Star {
  const { link } = useShell();
  const preferences = useContext(PreferencesContext);
  const away = useAway();
  const [due, show] = useState(false);
  const [prompt] = useState(
    () =>
      new StarPrompt({
        ask: () => link.computer('get-github-star'),
        show,
        // Who asks for the star shows and copies the address itself (front.tsx).
        open: () => {},
        load: () => preferences.get(STAR_BOX),
        save: (state) => preferences.set(STAR_BOX, state),
      }),
  );
  const last = useRef(Date.now());
  useEvery(STAR_STEP_MS, () => {
    const now = Date.now();
    const step = now - last.current;
    last.current = now;
    // A second window is no second use.
    if (!link.second && !away()) void prompt.use(step);
  });
  return { due, starred: () => prompt.star(), close: () => prompt.close() };
}
