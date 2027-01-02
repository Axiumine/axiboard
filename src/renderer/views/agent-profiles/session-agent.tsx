// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mark of the agent a session is of, on its row and its header. Main puts the agent's id and name on the row; its look
// and its name of now come from the list of the agents. A deleted agent keeps its name. A click opens its page, where
// there is one.
import type { MouseEvent, ReactElement } from 'react';
import { fieldsOf } from '../../../common/unknown-values';
import { mountIsland, unmountIsland } from '../../app/mount';
import { useValue } from '../../state/useStore';
import { AgentMark } from './agent-look';
import { loadAgents } from './agents-store';
import { agentsData } from './agents-view-state';

/** A session's row, of which only `agentId` and `agentName` are read. */
export type AgentOfSession = object;

let openPage: ((id: string) => void) | null = null;

/** The main window says how an agent's page opens (install.tsx); the other windows have none. */
export function setAgentPageOpener(open: (id: string) => void): void {
  openPage = open;
}

let isWatching = false;

/** Reads the agents now and at every change: for a window without the Agents tab, which reads them for itself. */
export function watchAgents(): void {
  if (isWatching) return;
  isWatching = true;
  void loadAgents();
  window.api.onAgentProfilesChanged(() => {
    void loadAgents();
  });
}

interface MarkProps {
  session: AgentOfSession | undefined;
  size: number;
}

/** The agent as the mark shows it: as it is now, else under the name its session kept. */
function useShownAgent(id: string, name: string) {
  const { rows, status } = useValue(agentsData);
  const agent = rows.find((row) => row.id === id);
  if (agent) return { title: `Agent: ${agent.name}`, icon: agent.icon, color: agent.color, isThere: true, isGone: false };
  const isGone = status === 'ready';
  return { title: isGone ? `${name} (deleted agent)` : `Agent: ${name}`, icon: 'sparkle', color: 'indigo', isThere: false, isGone };
}

export interface AgentNow {
  name: string;
  /** What the agent is for; '' when it is not known. */
  role: string;
  title: string;
}

/** The agent over its sessions: the name and the role it has now, else the name they kept. Null is the group of the sessions of no agent. */
export function useAgentNow(id: string | null, name: string): AgentNow {
  const { rows, status } = useValue(agentsData);
  if (id === null) return { name, role: '', title: 'Sessions that no agent works in' };
  const agent = rows.find((row) => row.id === id);
  if (agent) return { name: agent.name, role: agent.role, title: `Agent: ${agent.name}` };
  return { name, role: '', title: status === 'ready' ? `${name} (deleted agent)` : `Agent: ${name}` };
}

function Mark({ id, name, size }: Readonly<{ id: string; name: string; size: number }>): ReactElement {
  const { title, icon, color, isThere, isGone } = useShownAgent(id, name);
  const look = <AgentMark icon={icon} color={color} size={size} />;
  const open = openPage;
  if (!isThere || !open) {
    return (
      <span className={`agp-session-mark${isGone ? ' is-gone' : ''}`} role="img" aria-label={title} title={title}>
        {look}
      </span>
    );
  }
  const onClick = (event: MouseEvent): void => {
    // The row or the header under the mark does not get the click.
    event.stopPropagation();
    open(id);
  };
  return (
    <button type="button" className="agp-session-mark" aria-label={title} title={title} onClick={onClick}>
      {look}
    </button>
  );
}

/** The mark of the session's agent; nothing for a session without one. */
export function SessionAgentMark({ session, size }: Readonly<MarkProps>): ReactElement | null {
  const { agentId, agentName } = fieldsOf(session);
  if (typeof agentId !== 'string' || !agentId) return null;
  return <Mark id={agentId} name={typeof agentName === 'string' && agentName ? agentName : 'Agent'} size={size} />;
}

const HOST = 'agp-session-agent';

/**
 * The mark in a header the page draws by hand: in an element of its own in `parent`, before `before`. A session without
 * an agent, or none, takes it away.
 */
export function paintSessionAgent(parent: Element, before: Element | null, session: AgentOfSession | null | undefined, size = 16): void {
  let host = parent.querySelector(`:scope > .${HOST}`);
  if (!session || typeof fieldsOf(session).agentId !== 'string') {
    if (!host) return;
    unmountIsland(host, { sync: true });
    host.remove();
    return;
  }
  if (!host) {
    host = parent.ownerDocument.createElement('span');
    host.className = HOST;
    parent.insertBefore(host, before);
  }
  mountIsland(host, <SessionAgentMark session={session} size={size} />, { sync: true });
}
