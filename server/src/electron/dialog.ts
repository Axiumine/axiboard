// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Electron's `dialog`, with nobody to answer: a question gets the answer of its cancel button, never the first one (the
// first is "Trust and Start" for the trust of folders, app/folder-trust.ts). What was asked goes in the log.

interface Question {
  message?: string;
  buttons?: string[];
  cancelId?: number;
}

/** Where what nobody can read on a screen goes. */
type Heard = (text: string) => void;

let heard: Heard = () => undefined;

export function onDialog(listener: Heard): void {
  heard = listener;
}

/** Electron's window of the dialog, when there is one, comes first. */
function answer(args: unknown[]): number {
  const { message = '', buttons = [], cancelId } = (args.at(-1) ?? {}) as Question;
  const response = cancelId ?? Math.max(1, buttons.length - 1);
  heard(`[dialog] "${message}" answered with "${buttons[response] ?? 'cancel'}"`);
  return response;
}

export const dialog = {
  showMessageBox: (...args: unknown[]): Promise<{ response: number; checkboxChecked: boolean }> => Promise.resolve({ response: answer(args), checkboxChecked: false }),
  showMessageBoxSync: (...args: unknown[]): number => answer(args),
  showOpenDialog: (): Promise<{ canceled: boolean; filePaths: string[] }> => Promise.resolve({ canceled: true, filePaths: [] }),
  showSaveDialog: (): Promise<{ canceled: boolean; filePath: string }> => Promise.resolve({ canceled: true, filePath: '' }),
  showErrorBox: (title: string, content: string): void => {
    heard(`${title}\n\n${content}`);
  },
};
