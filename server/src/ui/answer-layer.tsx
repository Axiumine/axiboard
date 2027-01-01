// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box over the page that has the keyboard to itself (waiting.ts). A dialog comes before it: it is drawn again once
// the dialog is answered, so that one key never answers two things.
import type { ReactNode } from 'react';
import { Above } from './dialog-layer';
import type { DialogHost } from './dialog-store';
import { useStore } from './store';
import type { Waiting } from './waiting';

export function AnswerLayer({ waiting, dialogs }: Readonly<{ waiting: Waiting; dialogs: DialogHost }>): ReactNode {
  const box = useStore(waiting.box);
  const asked = useStore(dialogs.asked).length > 0;
  return box && !asked ? <Above>{box(() => waiting.box.set(() => null))}</Above> : null;
}
