// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Between the first window and a second one (engine/window-server.ts, window-client.ts): a Unix socket of the user alone
// in the data folder, never a port of the network, with a message of JSON on each line. The second greets with its
// version and gets a code; only after the person's yes to that code in the first window (engine/window-door.ts) does the
// first say hello, with its version and its methods. The second then calls it by name, with a number the answer carries;
// the first also tells every event and every alert.
import { isRecord } from '@axiboard/shared/is-record';
import type { Socket } from 'node:net';
import path from 'node:path';

/** A second window that asks to be let in: the code it shows, and the person's answer in the first window. */
export interface WindowAsk {
  readonly code: string;
  readonly answer: (yes: boolean) => void;
}

/** Puts the question to the person. Answers how to take it away, as once nobody can answer it any more. */
export type AskListener = (ask: WindowAsk) => () => void;

/** Set in every session the program starts (engine/boot.ts): a second window is not opened from inside one. */
export const SESSION_MARK = 'AXIBOARD_SERVER_SESSION';

/** Whether this is the environment of a session of Axiboard's: its mark, or the token of its tools. A help, no barrier. */
export const inSession = (env: Readonly<Record<string, string | undefined>>): boolean => Object.keys(env).some((name) => name === SESSION_MARK || name.startsWith('AXIBOARD_MCP_TOKEN'));

/** What a window asks of what runs on repositories (engine/git-running.ts): the program's own, no channel of the app. */
export const GIT_RUNNING = 'server-git-running';
/** Gives up the download of a new version (electron/updater.ts): the program's own too. */
export const STOP_UPDATE = 'server-stop-update';

/** In a folder of its own, which only the user enters. */
export const windowSocket = (dataDir: string): string => path.join(dataDir, 'server', 'window', 'window.sock');

export const lineOf = (message: object): string => `${JSON.stringify(message)}\n`;

/** A line that is no message of ours ends the connection. */
function hear(socket: Socket, line: string, heard: (message: Readonly<Record<string, unknown>>) => void): void {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    message = null;
  }
  if (isRecord(message)) heard(message);
  else socket.destroy();
}

/** Hands over each message the socket gives, however it is cut on the way. */
export function readMessages(socket: Socket, heard: (message: Readonly<Record<string, unknown>>) => void): void {
  let parts: string[] = [];
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    const [head, ...rest] = chunk.split('\n');
    parts.push(String(head));
    for (const next of rest) {
      hear(socket, parts.join(''), heard);
      parts = [next];
    }
  });
}
