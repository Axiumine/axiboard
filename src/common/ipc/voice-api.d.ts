// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { AppCommandDone, AskedAppCommand } from '../shortcuts/app-commands';

/** The part of window.api for the voice (src/main/app/voice-wiring.ts; types.ts has the rest). */
export interface VoiceApi {
  /** The window is asked to do one of the harmless commands of the app: answer with answerAppCommand. */
  onAppCommandAsked(callback: (id: number, command: AskedAppCommand) => void): () => void;
  /** `isDone` is false when there was nothing here to do it on. */
  answerAppCommand(id: number, isDone: AppCommandDone): void;
}
