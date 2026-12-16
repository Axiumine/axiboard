// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** A file given to the app by hand: dropped on it, or pasted. */
export type GivenFile = { uri: string; name: string; mimeType?: string; size: number };

/** On a computer, files dropped over the view this is in, or pasted in it: FileDrop.web.tsx. Nothing on a phone. */
export function FileDrop(_props: { label: string; onFiles: (files: GivenFile[]) => void; paste?: boolean }) {
  return null;
}
