// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the box of a session that does not run says under its terminal, and what its keys do then. "r" is offered only
// where it can work: a saved conversation is resumed, and a session started here that saved none is started again, as the
// desktop does with its row. A plain terminal has neither.
import { useContext } from 'react';
import { CHECK_COMMAND } from '../../../../src/common/other-clis';
import { useDead } from '../../ui/dead-sessions';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { PreferencesContext } from '../../ui/preferences';
import { useStore } from '../../ui/store';
import { isSaved, keptStart, resumeSession } from '../sessions/start-again';
import type { Phase } from './attachment';
import { outputsOf } from './last-output';

const WORDS = {
  resume: 'This session is not running. Press r to resume it.',
  'start again': 'This session ended before it saved a message. Press r to start it again.',
  nothing: 'This session is not running, and it saved no conversation to resume.',
};
const HELP = ' Is its program installed? i opens Installation.';
/** Of a CLI the user added, which Axiboard only starts. */
const ENDED = 'This session is not running.';

/** Whether the computer has a conversation of a session that ended; it has until it says otherwise. */
function useSaved(sessionId: string, ended: boolean): boolean {
  const saved = useLoaded(ended ? `saved:${sessionId}` : 'saved', (link) => (ended ? isSaved(link, sessionId) : Promise.resolve(true)), ['projects-changed']);
  return saved.data ?? true;
}

/** What "r" does: null for nothing. */
function useAgain(sessionId: string, saved: boolean): 'resume' | 'start again' | null {
  const preferences = useContext(PreferencesContext);
  if (saved) return 'resume';
  const start = keptStart(preferences, sessionId);
  return start && start['runtime'] !== 'terminal' ? 'start again' : null;
}

interface Box {
  readonly sessionId: string;
  readonly focused: boolean;
  readonly onResumed: (sessionId: string) => void;
}

/** What is said of one that ran a CLI the user added; null for any other. */
function useOtherEnd(sessionId: string): string | null {
  const { link } = useShell();
  const dead = useDead(link).get(sessionId);
  if (!dead?.otherCli) return null;
  return dead.failed ? `${ENDED} ${CHECK_COMMAND}` : ENDED;
}

/** The same of a session of a known CLI, or of a plain terminal. */
function useKnownEnd({ sessionId, focused, onResumed }: Box, phase: Phase, attach: () => void): string {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const saved = useSaved(sessionId, phase === 'ended');
  const again = useAgain(sessionId, saved);
  // Only one that died left what it wrote: with nothing saved, its program may not be there.
  const died = useStore(outputsOf(link)).has(sessionId);
  const help = !saved && died && link.has('check-installation-part');
  const resume = async (): Promise<void> => {
    // One started here that never saved a message is started again, and comes back under a new id.
    const resumed = await resumeSession(link, preferences, { sessionId });
    if (resumed !== sessionId) onResumed(resumed);
    else attach();
  };
  const run = (): void => void resume().catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  useKeys(focused && (phase === 'ended' || phase === 'failed'), [...(again ? [{ key: 'r', label: again, run }] : []), ...(help ? [{ key: 'i', label: 'installation', run: () => navigation.open('installers.check', {}) }] : [])]);
  return `${WORDS[again ?? 'nothing']}${help ? HELP : ''}`;
}

/** Gives a box whose session is over its keys; answers the words for one that ended. */
export function useEnding(box: Box, phase: Phase, attach: () => void): string {
  const other = useOtherEnd(box.sessionId);
  // One of a CLI the user added has nothing to resume, and the check of the installation knows nothing of its program:
  // it takes no key.
  const words = useKnownEnd(box, other === null ? phase : 'waiting', attach);
  return other ?? words;
}
