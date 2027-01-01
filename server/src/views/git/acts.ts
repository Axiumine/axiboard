// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the dialogs do with the repository they were opened on (action-dialog.ts).
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import type { Acts } from './action-dialog';
import { movedText, readCheckout, type Checkout } from './checkout';
import type { Runner } from './runner';

export interface ActsOn {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly runner: Runner;
  readonly copy: (text: string) => unknown;
  readonly id: string;
  readonly folder: string;
  /** What was checked out when the menu was opened. */
  readonly seen: Checkout;
}

/** `label` is what is said of an action while it runs: the button's words. */
export function actsOn({ link, dialogs, runner, copy, id, folder, seen }: ActsOn, label: string): Acts {
  return {
    run: (actionId, params) => runner.attempt({ folder, label, actionId, params }),
    confirm: (title, text, yes) => dialogs.confirm({ title: plainText(title), text: plainText(text), yes, danger: true }),
    moved: async (commit = false) => movedText(seen, await readCheckout(link, id, folder), commit),
    copy: (text) => {
      copy(text);
    },
  };
}
