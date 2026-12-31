// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session of an agent that starts only after the user's yes, asked by the voice or by an app outside Axiboard
// (manage/asked-start.ts). What the user reads is what the launch will put together (agents/agent-launch.ts): the
// agent's model and permissions for a start of the user's own; for one somebody else asks, the folder's permissions, or
// the agent's where they are stricter.

import type { AgentProfile } from '../../../shared/src/agent-profile';
import { agentPolicy, starterOf } from '../agents/launch-policy';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { detailsOf, sealOf, type AskedStart } from '../manage/asked-start';
import { quoted } from '../manage/confirm-text';
import { MODEL_OPTIONS } from '../start-choice';

export interface Named {
  model?: string | undefined;
  effort?: string | undefined;
}

export interface AgentStart {
  /** With the options the session will have. */
  shown: AskedStart;
  /** What the launch is given: main puts the agent over it again. */
  options: Record<string, unknown>;
  details: (prompt: string, name?: string) => ConfirmationDetail[];
  seal: string;
}

/** `base`: the folder's options with what was named. `launchedBy`: the app that asks, when it is not the user. */
export function agentStart(base: AskedStart, profile: AgentProfile, { model, effort }: Named, launchedBy?: string): AgentStart {
  const keys = MODEL_OPTIONS[base.cli];
  const agentOverrides = { ...(model !== undefined && { [keys.model]: model }), ...(effort !== undefined && { [keys.effort]: effort }) };
  const options = { ...base.options, agentProfileId: profile.id, agentOverrides, ...(launchedBy !== undefined && { agentHow: 'called' }) };
  const asked = { ...options, ...(launchedBy !== undefined && { launch: { launchedBy } }) };
  const policy = agentPolicy({ options: asked, cli: base.cli, profile, saved: null, starter: starterOf(asked, null) });
  const shown = { ...base, options: { ...policy.options } };
  delete shown.options.agentProfileId;
  delete shown.options.agentOverrides;
  delete shown.options.agentHow;
  delete shown.options.launch;
  return {
    shown,
    options,
    details: (prompt, name) => [{ label: 'Agent', value: quoted(profile.name) }, ...detailsOf(shown, prompt, name)],
    seal: JSON.stringify([sealOf(shown), profile.id, profile.revision]),
  };
}

/** Whether the agent's permissions are not the folder's: looser ones, or stricter ones. */
export function isWiderThanFolder(base: AskedStart, { shown }: AgentStart): boolean {
  return ['permissionMode', 'dangerouslySkipPermissions', 'codexSandbox', 'codexApproval'].some((key) => (shown.options[key] ?? null) !== (base.options[key] ?? null));
}
