// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A start chosen in a dialog: one with an agent is checked first (start-checks.ts), any other goes on at once.
import { AGENT_CLIS } from '../../../../shared/src/agent-profile';
import { alertOnTarget } from '../../ui/overlay-target';
import { messageOf } from '../../../common/unknown-values';
import { claudeAccountIn, startWithChecks } from '../agent-profiles/start-checks';
import type { Values } from '../session-config-form/form-model';

export interface StartPlace {
  projectPath: string;
  projectId?: string | null | undefined;
}

export function startChecked(place: StartPlace, options: Values, start: () => unknown): void {
  const { agentProfileId, runtime } = options;
  if (typeof agentProfileId !== 'string') {
    void start();
    return;
  }
  const cli = AGENT_CLIS.find((one) => one === runtime);
  const request = { profileId: agentProfileId, projectId: place.projectId ?? null, projectPath: place.projectPath, ...(cli && { cli }), ...claudeAccountIn(options) };
  startWithChecks(request, start).catch((error: unknown) => alertOnTarget(messageOf(error)));
}
