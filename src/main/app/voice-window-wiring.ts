// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window of the voice, put together with the app: what it hears of, and
// what brings it in front of the user.
import type { Sink } from '../broadcast';
import { page } from '../app-paths';
import type { Confirmations } from '../manage/confirmations';
import type { Board } from '../reasoning/board';
import { waitsOn } from '../reasoning/board-view';
import type { Immediate } from '../voice/immediate';
import { Presence } from '../voice/presence';
import { VOICE_ID } from '../voice/voice-id';
import { VoiceWindow, type VoiceWindowDeps } from '../voice/window';

export interface VoiceWindowWiringDeps {
  /** The windows of pages of their own (page-windows.ts). */
  windows: { createPageWindow: VoiceWindowDeps['createPageWindow']; toolWindowSettings: VoiceWindowDeps['settingsOf'] };
  screen: VoiceWindowDeps['screen'];
  mainWindow: VoiceWindowDeps['mainWindow'];
  addSink: (sink: Sink) => unknown;
  confirmations: () => Pick<Confirmations, 'list'>;
  immediate: () => Pick<Immediate, 'turns' | 'dropList'>;
  board: Pick<Board, 'view' | 'windowClosed'>;
}

const TURNS = 'voice-turns-changed';
const QUESTIONS = 'confirmations-changed';
const BOARD = 'voice-board-changed';
/** After these there may be something else to read, or to answer. */
const BRINGS = new Set([TURNS, QUESTIONS, BOARD]);
/** What its page follows. */
const HEARS = new Set([...BRINGS, 'session-changes-changed', 'shortcuts-changed']);

export interface VoiceWindowOfApp {
  /** The user asked for it. */
  open(): void;
  /** What waits for the user is to be seen. */
  show(): void;
}

export function createVoiceWindow({ windows, screen, mainWindow, addSink, confirmations, immediate, board }: VoiceWindowWiringDeps): VoiceWindowOfApp {
  const window = new VoiceWindow({
    createPageWindow: windows.createPageWindow,
    settingsOf: windows.toolWindowSettings,
    screen,
    page: page('voice.html'),
    mainWindow,
    onFocus: () => {
      presence.isTheirs();
    },
    onClosed: () => {
      presence.closed();
      immediate().dropList();
      board.windowClosed();
    },
  });
  const presence = new Presence(window);
  const waits = (): string | null =>
    confirmations()
      .list()
      .find(({ sessionId }) => sessionId === VOICE_ID)?.id ?? waitsOn(board.view());
  addSink((channel, args) => {
    if (!HEARS.has(channel)) return;
    window.send(channel, args);
    if (BRINGS.has(channel)) presence.follow({ last: immediate().turns().at(-1), waits: waits() });
    if (channel === BOARD && board.view()?.plan) window.roomForPlan();
  });
  return {
    open: () => {
      presence.isTheirs();
      window.open();
    },
    show: () => {
      presence.show();
    },
  };
}
