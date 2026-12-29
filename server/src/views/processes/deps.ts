// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an action of these views needs of the shell: the engine and the dialogs.
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';

export interface ActionDeps {
  readonly link: Pick<Link, 'request'>;
  readonly dialogs: Pick<Dialogs, 'confirm' | 'notice'>;
}

/** The words of what was thrown. */
export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Runs an action that a key starts; what it did not say itself becomes a notice. */
export function launch(dialogs: Pick<Dialogs, 'notice'>, work: Promise<unknown>): void {
  work.catch((error: unknown) => {
    dialogs.notice(errorText(error), 'error');
  });
}
