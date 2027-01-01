// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What every section of an agent's page is given.
import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';
import { useEffect } from 'react';

export interface TabProps {
  readonly agent: AgentProfile;
  readonly row: AgentProfileRow | undefined;
  readonly focused: boolean;
  readonly reload: () => void;
  /** Shows another section of the page. */
  readonly go: (section: string) => void;
  /** Said while a difference is on screen, as "[" and "]" are then its keys. It is always the same function. */
  readonly onDiff: (shown: boolean) => void;
}

/** For the part that shows a difference. */
export function useDiffKeys(onDiff: TabProps['onDiff']): void {
  useEffect(() => {
    onDiff(true);
    return () => onDiff(false);
  }, [onDiff]);
}
