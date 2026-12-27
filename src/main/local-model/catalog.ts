// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The models the app offers to download, with what was measured of them: 130
// commands in Italian and English, with the tools of the voice. Any other that
// Ollama has on this computer can be chosen too, if it can call tools and is in
// GGUF (names.ts says why). These are named with their format: without it, a Mac
// with an Apple chip gets another one.

export interface OfferedModel {
  name: string;
  /** What it takes on the disk. */
  gigabytes: number;
  about: string;
}

export const DEFAULT_MODEL = 'qwen3.5:4b-q4_K_M';

export const OFFERED: readonly OfferedModel[] = [
  { name: DEFAULT_MODEL, gigabytes: 3.3, about: 'Quick, and enough for the commands. It takes 4 to 8 GB of memory while it is in use.' },
  { name: 'qwen3.5:9b-q4_K_M', gigabytes: 6.6, about: 'Larger and slower. For a computer with memory to spare: it was not measured.' },
];

export const isOffered = (name: string): boolean => OFFERED.some((model) => model.name === name);
