// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions that wait for a yes or no on the computer: a tool
// asks before it starts a command, or does what cannot be taken back. The first
// answer wins, here, on another phone or in a window. A computer from before
// them offers no method for them: it is never asked, and nothing is shown.
// Those about the screen of a Mac come after them, on a phone that may sign a yes.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import type { Confirmation } from '@axiboard/shared/remote/dto';
import { useScreenYes } from '@/screen-yes/queries';
import { request, useCapability } from '@/store/connection';

const NONE: Confirmation[] = [];

/** The open questions; a confirmations-changed event reads them again (store/connection.ts). */
export function useConfirmations(): Confirmation[] {
  const offered = useCapability('get-confirmations');
  const { data } = useQuery({ queryKey: ['confirmations'], queryFn: () => request('get-confirmations'), enabled: offered });
  const own = offered && data ? data : NONE;
  const { questions } = useScreenYes();
  return useMemo(() => (questions.length ? [...own, ...questions] : own), [own, questions]);
}
