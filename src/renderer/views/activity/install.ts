// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What installing the project page does for the Activity tab: hands it the app's way to open a session (see openers.ts).
import { openConversation, openStartedSession, scheduleReview } from './open-session';
import { setOpeners } from './openers';

export function installActivity(): void {
  setOpeners({ conversation: openConversation, started: openStartedSession, schedule: scheduleReview });
}
