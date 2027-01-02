// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice of the computer and its board for a paired device, to look at (src/main/remote-voice.ts): never what was said or typed.

export interface VoiceStepDto {
  /** Null for a step that uses the screen: its text may hold what is to be typed there. */
  text: string | null;
  /** The apps whose screen it uses. */
  apps: string[];
  state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped';
  /** It is the one to do now, and the user does it, at the computer. */
  isYours: boolean;
}

export interface VoicePlanDto {
  id: string;
  state: 'proposed' | 'approved' | 'paused' | 'done' | 'stopped' | 'withdrawn' | 'expired';
  goal: string;
  steps: VoiceStepDto[];
}

export interface VoiceThinkerDto {
  label: string;
  model: string;
  effort: string;
  isLocal: boolean;
}

/** A CLI that the user let think about their tasks. */
export interface VoiceAllowedDto {
  provider: string;
  label: string;
}

export interface VoiceBoardDto {
  /** Who thinks now, and at what; with `asks`, who will once the user says yes at the computer: nothing was sent. */
  thinking: { by: VoiceThinkerDto; at: 'plan' | 'change' | 'explanation'; asks: boolean } | null;
  /** Who wrote the plan; null for one made while talking, by the local model. */
  by: VoiceThinkerDto | null;
  /** How many texts left the computer for it. Their words hold what was said, and are read there. */
  sent: number;
  /** Something went wrong; what it was is read at the computer. */
  hasProblem: boolean;
  plan: VoicePlanDto | null;
}

export interface VoiceNowDto {
  /** The microphone of the computer hears. */
  isListening: boolean;
  /** What the voice is at: the model thinks, or something is being done. */
  doing: 'thinking' | 'working' | null;
  board: VoiceBoardDto | null;
}
