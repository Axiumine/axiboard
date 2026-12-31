// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of the main window, as the dictation asks for them.
import { currentPlace } from '../../app/nav/current-place';
import { DIALOGS } from '../../app/shortcuts/bindings';
import { openSessions } from '../../app/shell/state';
import type { SessionsOfPage } from './dictation-target';

export const mainWindowSessions: SessionsOfPage = {
  ofTerminal: (element) => [...openSessions].find(([, session]) => session.element.contains(element))?.[0],
  inView: () => {
    // What is behind a dialog is not what the user is speaking to.
    const place = document.querySelector(DIALOGS) ? null : currentPlace();
    return place?.kind === 'session' ? place.session.sessionId : null;
  },
};
