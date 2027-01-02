// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A menu whose entries say what they do: one is picked in a dialog, and runs.
import type { Dialogs } from './contract';

interface Runnable {
  readonly id: string;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly run: () => unknown;
}

export async function pickAndRun(dialogs: Dialogs, title: string, items: readonly Runnable[]): Promise<void> {
  const picked = await dialogs.pick({ title, choices: items.map(({ id, title: words, detail }) => ({ id, title: words, ...(detail ? { detail } : {}) })) });
  await items.find(({ id }) => id === picked)?.run();
}
