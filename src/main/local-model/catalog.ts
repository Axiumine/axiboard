// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The models the app offers to download, with what was measured of them: 130
// commands in Italian and English, with the tools of the voice. Any other that
// Ollama has on this computer can be chosen too, if it can call tools.

export interface OfferedModel {
  name: string;
  /** What it takes on the disk; Ollama has files of its own for each system. */
  gigabytes: number;
  about: string;
}

export const DEFAULT_MODEL = 'qwen3.5:4b';

export const OFFERED: readonly OfferedModel[] = [
  { name: DEFAULT_MODEL, gigabytes: 4, about: 'Quick, and enough for the commands. It takes about 5 GB of memory while it is in use.' },
  { name: 'qwen3.5:9b', gigabytes: 8, about: 'Larger and slower. For a computer with memory to spare: it was not measured.' },
];

export const isOffered = (name: string): boolean => OFFERED.some(model => model.name === name);
