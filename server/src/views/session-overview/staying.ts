// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is started, resumed or forked from a page of cards stays on it, from a card's menu, the palette and the keys, as
// on the desktop: it goes in front there. The New session and New squad forms come back to the page once they started.
import type { Navigation } from '../../ui/contract';
import type { Preferences } from '../../ui/preferences';
import { resumedOnPage, startedOnPage } from './memory';

/** The forms that start what goes on the page. */
const FORMS: ReadonlySet<string> = new Set(['sessions.new', 'sessions.squad']);

interface Stay {
  readonly preferences: Preferences;
  /** The scope of the page on screen; undefined when none is. */
  readonly scope: () => string | undefined;
  /** Whether the session was there already: its card keeps its place. */
  readonly knows: (sessionId: string) => boolean;
}

export function stayingOn(navigation: Navigation, { preferences, scope, knows }: Stay): Navigation {
  const open: Navigation['open'] = (viewId, target) => {
    const page = scope();
    const { sessionId, focusOn } = target;
    // A "Split…" asks the terminal view for the split: that one goes there.
    if (page !== undefined && viewId === 'terminal.live' && sessionId && !focusOn) {
      const stays = knows(sessionId) ? resumedOnPage : startedOnPage;
      stays(preferences, page, sessionId);
      return;
    }
    navigation.open(viewId, page !== undefined && FORMS.has(viewId) ? { ...target, focusOn: { ...focusOn, stay: page } } : target);
  };
  return { ...navigation, open };
}
