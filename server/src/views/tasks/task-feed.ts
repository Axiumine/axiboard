// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a task's log writes into its terminal: the output its run kept, then what comes as the task writes it. What comes
// while the run is read is held and written once, as the desktop's log does.
import type { BoxRenderable } from '@opentui/core';
import type { TaskRun } from '@axiboard/shared/remote/dto-actions';
import { terminalIn, type TerminalHandle } from '../../ui/terminal-box';
import { screenOf } from '../../ui/terminal-screen';
import { scroll, type Motion } from '../terminal/scrollback';

/** What no pty wrote ends its lines with LF alone: a terminal needs CR too. */
const lines = (text: string): string => text.replace(/\r?\n/g, '\r\n');

export interface TaskFeed {
  /** The task wrote this now. */
  readonly chunk: (text: string) => void;
  /** The task says its state: a run that started at another time than the one on screen is to be read anew. */
  readonly started: (startedAt: unknown) => void;
  /** The run as it was read: written from its start when it is not the one on screen. */
  readonly read: (run: TaskRun | null) => void;
}

export function createTaskFeed(screen: () => TerminalHandle | null): TaskFeed {
  // null: what comes is written at once.
  let held: string | null = '';
  let shown: unknown;
  return {
    chunk: (text) => {
      if (held === null) screen()?.write(lines(text));
      else held += text;
    },
    started: (startedAt) => {
      if (startedAt !== shown) held ??= '';
    },
    read: (run) => {
      const startedAt = run?.startedAt ?? null;
      if (held === null && startedAt === shown) return;
      const kept = run?.output ?? '';
      const late = held ?? '';
      screen()?.replay(lines(kept.endsWith(late) ? kept : kept + late));
      held = null;
      shown = startedAt;
    },
  };
}

/** Scrolls the history of the terminal drawn in a box, when there is one. */
export function scrollIn(box: BoxRenderable | null, motion: Motion): void {
  const terminal = terminalIn(box);
  const on = terminal && screenOf(terminal);
  if (on) scroll(on, motion);
}
