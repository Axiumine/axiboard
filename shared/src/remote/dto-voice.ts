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

/** Something the device said to the voice of the computer, and what came of it: never what was said there. */
export interface VoiceTurnDto {
  id: number;
  said: string;
  /** What it was taken for; '' while nobody knows, or when it was not understood. */
  action: string;
  /** The name of what it is done on, after `action`: others may have written it. '' with none. */
  name: string;
  outcome: string;
  /** 'asks': the user is to choose, or to answer. 'unknown': it was not understood, and nothing was done. */
  state: 'working' | 'done' | 'asks' | 'failed' | 'unknown';
  /** The model of the computer is at work on it, and can be stopped. */
  isThinking: boolean;
  /** A list, to read or, with `isChoice`, to choose a line of by its place, from 1. */
  card: { title: string; isChoice: boolean; rows: { text: string; name?: string; detail?: string; at?: number }[] } | null;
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
