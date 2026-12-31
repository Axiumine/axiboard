// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an entry that is no longer valid says, with "Verify": it is looked at again, and what is still missing can be
// passed over when the user says the entry holds anyway.
import type { ReactElement } from 'react';
import type { AgentMemory } from '../../../../shared/src/agent-knowledge';
import { confirmOnTarget } from '../../ui/overlay-target';
import { MEMORY_WORDS, memoryStaleText } from '../../../../shared/src/agents-knowledge-memory';
import { changing } from './agent-changes';

async function verify(entry: AgentMemory, reload: () => void): Promise<void> {
  const first = await changing(() => window.api.verifyAgentMemory(entry.id, false));
  if (first?.stale && confirmOnTarget(`Still ${first.stale}.\n\n${MEMORY_WORDS.verifyNote}`)) await changing(() => window.api.verifyAgentMemory(entry.id, true));
  reload();
}

export function StaleNotice({ entry, reload }: Readonly<{ entry: AgentMemory; reload: () => void }>): ReactElement | null {
  if (!entry.stale) return null;
  return (
    <span className="agp-tag-warn">
      {memoryStaleText(entry.staleReason)}{' '}
      <button type="button" className="ws-btn ws-btn--sm agp-verify" onClick={() => void verify(entry, reload)}>
        Verify
      </button>
    </span>
  );
}
