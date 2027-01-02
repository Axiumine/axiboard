// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Lens's own two settings, on and its port. A phone may not set them (a web page without a login), so they go
// through the computer's channel, as the desktop's window sets them.
import { LENS_WARNING, LENS_WORDS } from '@axiboard/shared/knowledge-lens';
import type { Dialogs } from '../../ui/contract';
import type { Link } from '../../link/link';

/** Saves one of them; codebase-memory-mcp's settings are not sent back. */
export async function setLens(link: Link, key: string, value: string): Promise<null> {
  const answer = await link.computer('set-knowledge-config', key, value);
  if (answer.error) throw new Error(answer.error);
  return null;
}

/** Turns the Lens on after a yes that says what it opens; whether it was turned on. */
export async function turnLensOn(dialogs: Dialogs, link: Link): Promise<boolean> {
  const text = `${LENS_WORDS.about} ${LENS_WARNING}`;
  if (!(await dialogs.confirm({ title: 'Turn the Lens on?', text, yes: LENS_WORDS.turnOn, allows: true }))) return false;
  await setLens(link, 'ui_enabled', 'true');
  return true;
}
