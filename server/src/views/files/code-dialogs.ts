// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of the code pieces: what a language server, a formatter or the code graph says is the text of others, and
// a notice shows it as text.
import { useMemo } from 'react';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';

export function useCodeDialogs(): Dialogs {
  const { dialogs } = useShell();
  return useMemo<Dialogs>(() => ({ ...dialogs, notice: (text, kind) => dialogs.notice(plainText(text), kind) }), [dialogs]);
}
