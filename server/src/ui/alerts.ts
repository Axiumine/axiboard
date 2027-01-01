// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Alerts where the person sits. The engine decides what is told and when, as the desktop app does (Settings ›
// Notifications): a session that needs the person or has finished while nobody looked at it, one that went quiet, an
// agent's message. Here the terminal is asked to show each one (over SSH too, where the terminal can; through tmux, where
// it passes them on), its bell rings, and the window's title says how many sessions wait.
//
// A screen has nothing to do for this but to say which session it shows (views/terminal/seen.ts): that one is not told
// of while the terminal has the focus.
import { noticesFrom } from '@axiboard/shared/session-rows';
import type { Alert, Engine } from '../link/link';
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
 * Inside tmux, as in the Docker image, OpenTUI cannot tell which terminal is outside and chooses no sequence. OSC 9 is
 * the one most of them take; wrapped so, with each of its escapes doubled, tmux passes it on (allow-passthrough). Words
 * that begin with a digit would be one of OSC 9's own commands (a progress bar, a macro): a space goes before them.
 */
function throughTmux(title: string, body: string): string {
  const said = `${title}: ${body}`.replace(/^(?=\d)/, ' ');
  return `\u001bPtmux;\u001b\u001b]9;${said}\u0007\u001b\\`;
}

/**
 * Shows one alert on the terminal: its notification, where it can show one, and the bell. Make it before `stdout` is
 * guarded: the bell, and a notification sent through tmux, are written past the guard.
 */
export function alertTeller(terminal: Pick<AlertTerminal, 'triggerNotification'>, stdout: { write: (text: string) => unknown }, env: NodeJS.ProcessEnv): (alert: Alert) => void {
  const write = stdout.write.bind(stdout);
  return (alert) => {
    const [heading, body] = [oneLine(alert.title), oneLine(alert.body)];
    // False: the terminal has no way that OpenTUI knows of.
    if (terminal.triggerNotification(body, heading) === false && env['TMUX']) write(throughTmux(heading, body));
    write(BELL);
  };
}

/** Keeps the person told until the answered function is called. Call it before `stdout` is guarded (alertTeller). */
export function tellAlerts(engine: Engine, terminal: AlertTerminal, stdout: { write: (text: string) => unknown }, env: NodeJS.ProcessEnv): () => void {
  const tell = alertTeller(terminal, stdout, env);
  // The marks of the desktop app: the sessions that need the person, and those that finished unseen.
  const title = (notices: unknown): void => {
    const { ready, attention } = noticesFrom(notices);
    const waiting = new Set([...ready, ...attention]).size;
    terminal.setTerminalTitle(waiting ? `(${waiting}) ${TITLE}` : TITLE);
  };
  const offAlert = engine.onAlert?.(tell);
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
