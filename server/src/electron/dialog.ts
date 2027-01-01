// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Electron's `dialog`, with nobody to answer: a question gets the answer of its cancel button, never the first one (the
// first is "Trust and Start" for the trust of folders, app/folder-trust.ts). What was asked goes in the log. One that the
// interface has asked itself already, in the window's words, is confirmed (agreeing).

interface Question {
  message?: string;
  buttons?: string[];
  cancelId?: number;
}

/** Where what nobody can read on a screen goes. */
type Heard = (text: string) => void;

let heard: Heard | null = null;

export function onDialog(listener: Heard): void {
  heard = listener;
}

/** The file the next dialog that asks for one gets: the interface has asked the user for it already. */
let chosen: string | null = null;

/** Runs `run`, whose first dialog for a file, asked before anything is awaited, is answered with `file`. */
export function choosing<T>(file: string, run: () => T): T {
  chosen = file;
  try {
    return run();
  } finally {
    chosen = null;
  }
}

/** What the user has just agreed to in the interface: the one question that names it gets its "Confirm". */
let agreed: string | null = null;

/** Runs `run`, whose first question, asked before anything is awaited, is confirmed when it names `named`. */
export function agreeing<T>(named: string, run: () => T): T {
  agreed = named;
  try {
    return run();
  } finally {
    agreed = null;
  }
}

/** The "Confirm" of a question already asked, or undefined for any other question. */
function agreedTo(message: string, buttons: readonly string[]): number | undefined {
  if (agreed === null || !message.includes(`"${agreed}"`) || !buttons.includes('Confirm')) return undefined;
  agreed = null;
  return buttons.indexOf('Confirm');
}

function takeFile(): string | null {
  const file = chosen;
  chosen = null;
  return file;
}

function isQuestion(value: unknown): value is Question {
  return typeof value === 'object' && value !== null;
}

/** Electron's window of the dialog, when there is one, comes first. */
function answer(args: unknown[]): number {
  const asked = args.at(-1);
  const { message = '', buttons = [], cancelId } = isQuestion(asked) ? asked : {};
  const response = agreedTo(message, buttons) ?? cancelId ?? Math.max(1, buttons.length - 1);
  heard?.(`[dialog] "${message}" answered with "${buttons[response] ?? 'cancel'}"`);
  return response;
}

export const dialog = {
  showMessageBox: (...args: unknown[]): Promise<{ response: number; checkboxChecked: boolean }> => Promise.resolve({ response: answer(args), checkboxChecked: false }),
  showMessageBoxSync: (...args: unknown[]): number => answer(args),
  showOpenDialog: (): Promise<{ canceled: boolean; filePaths: string[] }> => {
    const file = takeFile();
    return Promise.resolve({ canceled: file === null, filePaths: file === null ? [] : [file] });
  },
  showSaveDialog: (): Promise<{ canceled: boolean; filePath: string }> => {
    const file = takeFile();
    return Promise.resolve({ canceled: file === null, filePath: file ?? '' });
  },
  showErrorBox: (title: string, content: string): void => {
    heard?.(`${title}\n\n${content}`);
  },
};
