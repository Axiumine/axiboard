// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A case filled in elsewhere that waits for the Trials of its agent to open it in their form.
import type { TrialCaseDraft } from '@axiboard/shared/agent-trials';
import { createStore } from '../../ui/store';

export interface WaitingTrial {
  readonly agentId: string;
  readonly draft: TrialCaseDraft;
}

export const waitingTrial = createStore<WaitingTrial | null>(null);
