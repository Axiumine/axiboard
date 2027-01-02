// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The room of a view for the action dialog it has open: while one is there, the view's list is not drawn and takes no
// key.
import { useRef, useState, type ReactNode } from 'react';
import type { ActionDialog, Acts } from './action-dialog';
import { ActionPanel } from './action-panel';

export interface ActionSlot {
  readonly open: boolean;
  readonly show: (dialog: ActionDialog, acts: Acts) => void;
  readonly panel: (focused: boolean) => ReactNode;
}

interface Shown {
  readonly dialog: ActionDialog;
  readonly acts: Acts;
  /** Each dialog opened starts from its own fields. */
  readonly key: number;
}

/** `cancel`: stops what the dialog runs. */
export function useActionSlot(cancel: () => void): ActionSlot {
  const [shown, setShown] = useState<Shown | null>(null);
  const count = useRef(0);
  return {
    open: shown !== null,
    show: (dialog, acts) => {
      count.current += 1;
      setShown({ dialog, acts, key: count.current });
    },
    panel: (focused) => (shown ? <ActionPanel key={shown.key} dialog={shown.dialog} acts={shown.acts} focused={focused} onClose={() => setShown(null)} onCancel={cancel} /> : null),
  };
}
