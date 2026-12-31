// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents of the computer as the phone shows them: their marks, their words, and what a start with one sends.

import type Ionicons from '@expo/vector-icons/Ionicons';

import { AGENT_COLOR_VARS, type AgentCli, type AgentHow } from '@axiboard/shared/agent-profile';
import type { RemoteAgentCheck, RemoteAgentDefaults } from '@axiboard/shared/remote/dto-agents';
import { colors } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

/** The desktop's names of an agent's icons (AGENT_ICONS), as the phone draws them. */
const ICONS: Readonly<Record<string, Icon>> = {
  sparkle: 'sparkles-outline',
  search: 'search-outline',
  check: 'checkmark-circle-outline',
  pencil: 'pencil-outline',
  terminal: 'terminal-outline',
  note: 'document-text-outline',
  branch: 'git-branch-outline',
  list: 'list-outline',
  globe: 'globe-outline',
  memory: 'hardware-chip-outline',
  clock: 'time-outline',
  file: 'document-outline',
  folder: 'folder-outline',
  tree: 'git-network-outline',
  merge: 'git-merge-outline',
  messages: 'chatbubbles-outline',
  play: 'play-outline',
  gear: 'settings-outline',
};

export const agentIcon = (name: string): Icon => ICONS[name] ?? 'person-circle-outline';

const PLAIN = '--axc-plain-';

/** The colour of an agent: the palette variable of its name ends in the colour itself, but for the accent. */
export function agentColor(name: string): string {
  const variable = (AGENT_COLOR_VARS as Readonly<Record<string, string>>)[name];
  return variable?.startsWith(PLAIN) ? `#${variable.slice(PLAIN.length)}` : colors.accent;
}

export const AGENT_CLI_LABELS: Readonly<Record<AgentCli, string>> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

export const HOW_LABELS: Readonly<Record<AgentHow, string>> = { started: 'Started', asked: 'Asked', called: 'Called by a session', scheduled: 'Scheduled' };

export const BILLING_LABELS: Readonly<Record<RemoteAgentCheck['billing'], string | null>> = { subscription: 'Runs on your subscription.', usage: 'Billed by usage.', unknown: null };

/** The default agent of a place: its track's, else its project's. */
export function defaultAgentOf(defaults: RemoteAgentDefaults | undefined, trackId: string | undefined): string | null {
  if (!defaults) return null;
  return (trackId ? defaults.tracks[trackId] : undefined) ?? defaults.project;
}

/** The options of a start with an agent: the computer puts the folder's values under them and the agent's over those. */
export function agentOptions(agentProfileId: string, readOnly: boolean): { agentProfileId: string; agentReadOnly?: true } {
  return { agentProfileId, ...(readOnly ? { agentReadOnly: true as const } : {}) };
}
