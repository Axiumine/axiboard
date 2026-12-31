// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

export type PaletteCommand = {
  id: string;
  label: string;
  group: string;
  run: () => void;
  /** A second choice: picked, the palette lists these instead of running `run`. */
  choices?: () => Promise<PaletteCommand[]>;
  /** A name it needs first: the palette's field asks for it, and Return gives it. */
  ask?: { title: string; run: (text: string) => void };
};

export const command = (id: string, label: string, group: string, run: () => void): PaletteCommand => ({ id, label, group, run });
