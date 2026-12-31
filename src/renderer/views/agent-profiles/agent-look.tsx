// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How an agent looks: its mark (an icon of the app in a circle of its color) and the names of the CLIs.
import type { CSSProperties, ReactElement } from 'react';
import { AGENT_COLOR_VARS, type AgentCli, type AgentColor, type AgentIcon } from '../../../../shared/src/agent-profile';
import { Icon } from '../../ui/Icon';
import { ICONS, PICONS } from '../../ui/icons';
import { harnessIcon } from '../../ui/utils';

/** The file of instructions each CLI reads by itself. */
export const CLI_GUIDES: Readonly<Record<AgentCli, string>> = { claude: 'CLAUDE.md', codex: 'AGENTS.md', opencode: 'AGENTS.md' };

export const CLI_NAMES: Record<AgentCli, string> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

type Draw = (size?: number) => string;

const ICON_SOURCES: Record<AgentIcon, Draw> = {
  sparkle: ICONS.sparkle,
  search: PICONS.search,
  check: PICONS.check,
  pencil: PICONS.pencil,
  terminal: PICONS.terminal,
  note: PICONS.note,
  branch: PICONS.branch,
  list: PICONS.list,
  globe: PICONS.globe,
  memory: ICONS.memory,
  clock: PICONS.clock,
  file: PICONS.file,
  folder: PICONS.folder,
  tree: PICONS.tree,
  merge: PICONS.merge,
  messages: PICONS.messages,
  play: PICONS.play,
  gear: PICONS.gear,
};

const isIcon = (name: string): name is AgentIcon => Object.hasOwn(ICON_SOURCES, name);
const isColor = (name: string): name is AgentColor => Object.hasOwn(AGENT_COLOR_VARS, name);

/** The icon by its name; a name this version does not know is drawn as the usual one. */
export const agentIcon = (name: string, size: number): string => ICON_SOURCES[isIcon(name) ? name : 'sparkle'](size);

export const agentColor = (name: string): string => `var(${AGENT_COLOR_VARS[isColor(name) ? name : 'indigo']})`;

export function AgentMark({ icon, color, size }: Readonly<{ icon: string; color: string; size: number }>): ReactElement {
  const style: CSSProperties & Record<'--agp-color', string> = { '--agp-color': agentColor(color), width: size, height: size };
  return (
    <span className="agp-mark" style={style} aria-hidden="true">
      <Icon svg={agentIcon(icon, Math.round(size * 0.55))} />
    </span>
  );
}

export function CliIcon({ cli, size = 12 }: Readonly<{ cli: AgentCli; size?: number }>): ReactElement {
  return (
    <span className={`pane-cli-icon is-${cli}`} title={CLI_NAMES[cli]}>
      <Icon svg={harnessIcon(cli, size)} />
    </span>
  );
}
