// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice as the engine tells it: what was said with what came of it, and the board of a task's plan. Each is read
// again at its event.
import type { VoiceTurn } from '../../../../src/common/ipc/voice-api';
import type { VoiceBoard } from '../../../../src/common/ipc/voice-plan-api';
import type { Link } from '../../link/link';
import { useLoaded, type Loaded } from '../../ui/hooks';

/** The voice is in the first window alone: a second one has no view of it, and is asked for no command. */
export const hasVoice = (link: Link): boolean => !link.second;

const NO_TURNS: VoiceTurn[] = [];

export function useTurns(): Loaded<VoiceTurn[]> {
  return useLoaded('voice-turns', (link) => (hasVoice(link) ? link.computer('get-voice-turns') : Promise.resolve(NO_TURNS)), ['voice-turns-changed']);
}

export function useBoard(): Loaded<VoiceBoard | null> {
  return useLoaded('voice-board', (link) => (hasVoice(link) ? link.computer('get-voice-board') : Promise.resolve(null)), ['voice-board-changed']);
}
