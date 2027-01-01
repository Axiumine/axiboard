// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Alerts where the person sits. The engine decides what is told and when, as the desktop app does (Settings ›
// Notifications): a session that needs the person or has finished while nobody looked at it, one that went quiet, an
// agent's message. Here the terminal is asked to show each one (over SSH too, where the terminal can), its bell rings,
// and the window's title says how many sessions wait.
//
// A screen has nothing to do for this but to say which session it shows (views/terminal/seen.ts): that one is not told
// of while the terminal has the focus.
import { noticesFrom } from '@axiboard/shared/session-rows';
import type { Engine } from '../link/link';
import { plainText } from './plain-text';

export const TITLE = 'Axiboard Server';
const BELL = '\u0007';

/** What an alert uses of OpenTUI's renderer. */
interface AlertTerminal {
  readonly triggerNotification: (message: string, title: string) => unknown;
  readonly setTerminalTitle: (title: string) => void;
}

/** On one line, and with nothing a terminal would take for a command: an agent's words are in it. */
const oneLine = (text: string): string => plainText(text).replace(/\s+/g, ' ').trim();

/**
 * Keeps the person told until the answered function is called. Call it before `stdout` is guarded: the bell is the one
 * thing written past the guard.
 */
export function tellAlerts(engine: Engine, terminal: AlertTerminal, stdout: { write: (text: string) => unknown }): () => void {
  const write = stdout.write.bind(stdout);
  // The marks of the desktop app: the sessions that need the person, and those that finished unseen.
  const title = (notices: unknown): void => {
    const { ready, attention } = noticesFrom(notices);
    const waiting = new Set([...ready, ...attention]).size;
    terminal.setTerminalTitle(waiting ? `(${waiting}) ${TITLE}` : TITLE);
  };
  const offAlert = engine.onAlert?.((alert) => {
    terminal.triggerNotification(oneLine(alert.body), oneLine(alert.title));
    write(BELL);
  });
  // False once an event says more than what is read at the start, or all is over.
  let first = true;
  const offEvent = engine.link.onEvent(({ event, args }) => {
    if (event !== 'session-notices-changed') return;
    first = false;
    title(args[0]);
  });
  title(undefined);
  engine.link.request('get-session-notices').then(
    (notices) => {
      if (first) title(notices);
    },
    () => undefined,
  );
  return () => {
    first = false;
    offAlert?.();
    offEvent();
    try {
      title(undefined);
    } catch {
      // A terminal that is gone takes no title: what the program does after this to end must still be done.
    }
  };
}
