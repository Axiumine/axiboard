// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session window's side of a terminal's replay, called where a terminal is made and started. The session window
// imports the terminals and the shell, so it is given here by app/wire/terminal.ts.
import { seam } from '../state/seam';
import type * as SessionWindow from '../views/session-window/session-window';

export type ReplayHooks = Pick<typeof SessionWindow, 'beginTerminalReplay' | 'endTerminalReplay'>;

export const [replayHooks, setReplayHooks] = seam<ReplayHooks>('the replay of the terminals');
