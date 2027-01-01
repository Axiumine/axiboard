// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What follows the New session form when a split or the Session Overview opened it: the new session goes beside the one
// it was asked for (focusOn.beside, on focusOn.side), in the dock of a page when focusOn.dock names its scope; the page
// it was started from comes back with it in front (focusOn.stay, the page's scope). focusOn.options fills the form with
// what the session beside was launched with.
import { isRecord } from '@axiboard/shared/is-record';
import type { Navigation, ViewTarget } from '../../ui/contract';
import { layoutsIn, splitBeside } from '../../ui/pane-layouts';
import type { Preferences } from '../../ui/preferences';
import { splitInDock } from '../session-overview/dock';
import { resumedOnPage, startedOnPage } from '../session-overview/memory';

/** The options the form was asked to show; none when the view was opened without. */
export function askedOptions({ focusOn }: ViewTarget): Record<string, unknown> {
  const asked = focusOn?.['options'];
  if (!asked) return {};
  const options: unknown = JSON.parse(asked);
  return isRecord(options) ? options : {};
}

/** Puts the new session beside the one it was asked for. */
function placeBeside(preferences: Preferences, focusOn: Readonly<Record<string, string>>, added: string): void {
  const { beside, side = 'right', dock } = focusOn;
  if (!beside) return;
  if (dock) splitInDock(preferences, dock, { beside, added, side });
  else splitBeside(layoutsIn(preferences), { beside, added, direction: side });
}

/** A pane there is no room for beside the others is shown alone (pane-commands.ts, Way). */
const shownAs = (at: ViewTarget, { side }: Readonly<Record<string, string>>): ViewTarget => (side === 'maximized' ? { ...at, focusOn: { ...at.focusOn, split: 'maximize' } } : at);

/** The navigation the form goes on with once the session starts. */
export function afterStart(navigation: Navigation, preferences: Preferences, { focusOn = {} }: ViewTarget): Navigation {
  const { beside, stay } = focusOn;
  if (!beside && !stay) return navigation;
  const open: Navigation['open'] = (viewId, at) => {
    const { sessionId } = at;
    if (sessionId) placeBeside(preferences, focusOn, sessionId);
    if (!sessionId || !stay) {
      navigation.open(viewId, shownAs(at, focusOn));
      return;
    }
    // A session resumed with options keeps its card's place; a new one goes on top.
    const stays = focusOn['resume'] ? resumedOnPage : startedOnPage;
    stays(preferences, stay, sessionId);
    navigation.close();
  };
  return { ...navigation, open };
}
