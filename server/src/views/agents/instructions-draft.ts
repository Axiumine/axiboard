// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is typed of an agent's instructions and not saved: kept by agent as on the desktop, over a restart too, so that a
// dropped connection loses nothing.
import { useDraft } from '../../ui/drafts';
import type { EditorDraft } from './editor';

export function useInstructionsDraft(agentId: string): EditorDraft {
  const [text, writeText] = useDraft(`agent-instructions:${agentId}`);
  const [base, writeBase] = useDraft(`agent-instructions-base:${agentId}`);
  return {
    // A draft differs from what it began on, so one of the two is not empty.
    left: text === '' && base === '' ? null : { text, base },
    keep: (typed) => {
      writeText(typed ? typed.text : '');
      writeBase(typed ? typed.base : '');
    },
  };
}
