// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What this phone may do about the screen of the computer in use, and the
// questions about it that it may answer.
import { useQuery } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';
import type { ScreenQuestions } from '@axiboard/shared/remote/dto-screen-yes';

import { signingKey, signingState } from '../../modules/axiboard-signing';
import { screenKeyName } from './key';

export type ScreenYes = ScreenQuestions & {
  /** Whether the phone has a fingerprint or a face to sign with. */
  isSet: boolean;
};

const NOTHING: ScreenYes = { can: 'nothing', questions: [], isSet: false };

/** Under the questions of the sessions: the same event reads both again (store/connection.ts). */
const KEY = ['confirmations', 'screen'];

async function read(desktopKey: string): Promise<ScreenYes> {
  const state = signingState();
  if (state === 'none') return NOTHING;
  const told = await request('get-screen-questions');
  const isSet = state === 'ready';
  if (told.can !== 'sign' || (await signingKey(screenKeyName(desktopKey))) !== null) return { ...told, isSet };
  // The Mac knows this phone, whose key is gone: its fingerprints changed, or the app was installed again.
  return { can: 'meet', questions: [], isSet };
}

export function useScreenYes(): ScreenYes {
  const offered = useCapability('get-screen-questions');
  const desktopKey = useConnection((s) => s.desktop?.desktopKey);
  const { data } = useQuery({ queryKey: [...KEY, desktopKey], queryFn: () => read(desktopKey!), enabled: offered && !!desktopKey });
  return offered && data ? data : NOTHING;
}

export const readScreenYesAgain = (): Promise<void> => queryClient.invalidateQueries({ queryKey: KEY });
