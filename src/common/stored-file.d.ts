// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** Something a model is made of, on this computer's disk: a file, or a folder of them. */
export interface StoredFile {
  path: string;
  bytes: number;
}
