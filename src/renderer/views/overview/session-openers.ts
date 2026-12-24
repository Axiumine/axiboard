// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that open the project's sessions: one of them, or the list of them, which is the Cards of its
// Session tab.
import { listPatch } from '../../../../shared/src/overview/list-view';
import { openInApp } from '../../app/shell/open-in-app';
import { openSessions, sessionMap } from '../../app/shell/state';
import { openConversation } from '../activity/open-session';
import { projectWindow } from '../project-page/project-window';
import { showProjectCards } from '../sessions-tab/sessions-tab';
import { askMainWindow, Gone, type Handlers } from './action-run';
import { ensureOverviewPrefs, setOverviewPrefs } from './overview';

export const SESSION_OPENERS = {
  'open-session': ({ id, title }) => {
    if (sessionMap().has(id) || openSessions.has(id)) openInApp({ kind: 'session', sessionId: id });
    else if (title) openConversation(id, title);
    else throw new Gone('This session is no longer here.');
  },
  'open-sessions': (action, run) => {
    if (projectWindow()) return askMainWindow(run);
    showProjectCards(run.project);
    // The choices are those of the project's cards once these are on screen.
    setOverviewPrefs({ ...listPatch(action, ensureOverviewPrefs().group.collapsed) });
    return undefined;
  },
} satisfies Partial<Handlers>;
