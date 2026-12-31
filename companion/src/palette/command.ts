// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

export type KeyPair = [mac: string, other: string];

export type PaletteCommand = {
  id: string;
  label: string;
  group: string;
  run: () => void;
  /** The desktop's keys for it, shown in Axiboard Remote where they work there: on a Mac, elsewhere. */
  keys?: KeyPair;
  /** A second choice: picked, the palette lists these instead of running `run`. */
  choices?: () => Promise<PaletteCommand[]>;
  /** A name it needs first: the palette's field asks for it, and Return gives it. */
  ask?: { title: string; run: (text: string) => void };
};

export const command = (id: string, label: string, group: string, run: () => void, keys?: KeyPair): PaletteCommand => ({ id, label, group, run, ...(keys ? { keys } : {}) });

/** The keys as this computer names them. */
export const keysText = ([mac, other]: KeyPair, platform: string): string => (/Mac/.test(platform) ? mac : other);
