// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Lens of the computer drawn on a paired device (src/main/remote-lens.ts).
import type { Maybe } from './maybe';

/** Whether the Lens is on and answers, and what it shows: null for a folder that is not indexed yet. */
export interface LensOpened {
  enabled: boolean;
  reachable: boolean;
  port: number;
  project: string | null;
  workspace: string;
}

export interface LensRequest {
  method: 'GET' | 'POST' | 'DELETE';
  /** From the root of the Lens, with its query. */
  path: string;
  /** JSON. */
  body?: Maybe<string>;
}

/** An answer of the Lens, its body compressed (gzip). `id`: where the rest of it is read, piece after piece, until `size`. */
export interface LensAnswer {
  status: number;
  type: string;
  id: string | null;
  size: number;
  base64: string;
}

export interface LensPiece {
  base64: string;
}
