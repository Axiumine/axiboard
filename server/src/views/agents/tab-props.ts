// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What every section of an agent's page is given.
import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';

export interface TabProps {
  readonly agent: AgentProfile;
  readonly row: AgentProfileRow | undefined;
  readonly focused: boolean;
  readonly reload: () => void;
}
