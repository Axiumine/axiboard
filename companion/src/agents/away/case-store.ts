// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The case being written on an agent's Trials tab (the desktop's trials-reads.ts): kept outside the screens, so that what
// was typed is there when the tab is left and come back to.

import { Alert } from 'react-native';
import { create } from 'zustand';

import { onComputerChange } from '@/store/connection';
import type { TrialCaseDraft } from '@axiboard/shared/agent-trials';
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';

export type OpenCase = { agentId: string; draft: TrialCaseDraft; from?: TrialCaseDraft; opening: number };

export const useOpenCase = create<{ open: OpenCase | null }>(() => ({ open: null }));

let openings = 0;
let watching = false;

/** The case of one computer goes when another is in use; heard from the first case on. */
function forgetWithComputer(): void {
  if (watching) return;
  watching = true;
  onComputerChange(() => useOpenCase.setState({ open: null }));
}

/** Whether the open case holds something not saved. One that was filled in for the user (no `from`) always does. */
export function isCaseUnsaved(): boolean {
  const { open } = useOpenCase.getState();
  return !!open && (!open.from || JSON.stringify(open.draft) !== JSON.stringify(open.from));
}

/** Puts a case in the form, once what another one holds is given up; `opened` runs only then. */
export function openCase(agentId: string, draft: TrialCaseDraft, from?: TrialCaseDraft, opened?: () => void): void {
  const put = () => {
    forgetWithComputer();
    openings += 1;
    useOpenCase.setState({ open: { agentId, draft, ...(from ? { from } : {}), opening: openings } });
    opened?.();
  };
  if (!isCaseUnsaved()) return put();
  Alert.alert(TRIAL_WORDS.discardOther, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: put },
  ]);
}

export const closeCase = (): void => useOpenCase.setState({ open: null });

/** Over the case as it is now: two changes in one go must both stay. */
export function changeCase(change: Partial<TrialCaseDraft>): void {
  useOpenCase.setState(({ open }) => ({ open: open && { ...open, draft: { ...open.draft, ...change } } }));
}
