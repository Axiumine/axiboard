// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new version says about itself: the notes of its release on GitHub, as its page shows them.
import { releaseNotes, type Get } from '../../engine/updates';
import type { Link } from '../../link/link';

interface Notes {
  readonly version: string;
  readonly text: string;
}

export async function readNotes(link: Link, get: Get): Promise<Notes> {
  const { version } = await link.request('updater-state');
  if (version === undefined) throw new Error('No new version is known.');
  return { version, text: await releaseNotes(version, get) };
}
