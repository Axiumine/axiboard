// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star, without its looks: as the desktop's (src/renderer/views/star/star-prompt.ts), it counts
// the time of use a minute at a time while the terminal has not lost the focus, asks GitHub about the account only once
// the box is due, and keeps the rest in this terminal's preferences (@axiboard/shared/star-state).
import { HOUR, addUsage, putAway, settle, starBoxDue, starState, type StarState } from '@axiboard/shared/star-state';
import { useBlur, useFocus } from '@opentui/react';
import { useRef, useState } from 'react';
import type { GithubStar } from '../../../../src/common/repository';
import { useEvery } from '../../ui/every';
import { useShell } from '../../ui/hooks';
import { preference, usePreference } from '../../ui/preferences';

export const STAR_STEP_MS = 60_000;

export const STAR_BOX = preference<StarState>('starBox', starState(null), starState);

/** What GitHub said of an account that has given no star, while the box shows for it. */
type Asked = Extract<GithubStar, 'not-starred' | 'no-account'>;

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

/** Asks GitHub about the account, again only after an hour when it did not answer. */
function useAsking(save: (state: StarState) => void) {
  const { link } = useShell();
  const [answer, setAnswer] = useState<Asked | null>(null);
  const asking = useRef(false);
  const retryAt = useRef(0);
  const ask = async (used: StarState): Promise<void> => {
    asking.current = true;
    const star = await link.computer('get-github-star').catch((): GithubStar => 'error');
    asking.current = false;
    if (star === 'error') retryAt.current = Date.now() + HOUR;
    else if (star === 'starred') save(settle(used));
    else setAnswer(star);
  };
  const askWhenDue = (used: StarState): void => {
    const now = Date.now();
    if (answer === null && !asking.current && now >= retryAt.current && starBoxDue(used, now)) void ask(used);
  };
  return { answer, askWhenDue, done: () => setAnswer(null) };
}

export function useStar(): Star {
  const { link } = useShell();
  const [state, save] = usePreference(STAR_BOX);
  const away = useAway();
  const { answer, askWhenDue, done } = useAsking(save);
  const last = useRef(Date.now());
  useEvery(STAR_STEP_MS, () => {
    const now = Date.now();
    const step = now - last.current;
    last.current = now;
    // A second window is no second use.
    if (link.second || away()) return;
    const used = addUsage(state, step);
    save(used);
    askWhenDue(used);
  });
  const put = (next: StarState): void => {
    save(next);
    done();
  };
  return {
    due: answer !== null && starBoxDue(state, Date.now()),
    starred: () => put(answer === 'no-account' ? settle(state) : putAway(state, Date.now())),
    close: () => put(putAway(state, Date.now())),
  };
}
