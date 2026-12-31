// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent in the list of the Agents tab: the row, drawn as a project's one, and the drawer of its last sessions.
import type { KeyboardEvent, MouseEvent, ReactElement } from 'react';
import type { AgentProfileRow, AgentSessionRow } from '../../../../shared/src/agent-profile';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { useValue } from '../../state/useStore';
import { isStarting, newSessionWithAgent, startingSessions } from './agent-actions';
import { AgentMark, CliIcon } from './agent-look';
import { openAgentSession, projectName, sessionAge, sessionTitleOf, useAgentSessions } from './agent-sessions';
import { openAgentPage } from './agents-page';
import { isAgentBusy, useBusyChanges } from './busy-agents';
import { whyNotStartable } from './startable';

/** How many of its last sessions the drawer shows. */
const IN_DRAWER = 3;

export const counted = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** Its second line: what it runs on, and what it has learned. */
function subOf({ model, effort, figures }: AgentProfileRow): string {
  const parts = [model || 'default model', effort];
  if (figures.memory) parts.push(counted(figures.memory, 'memory', 'memories'));
  if (figures.skills) parts.push(counted(figures.skills, 'skill'));
  return parts.filter(Boolean).join(' · ');
}

/** The dot of what its open sessions do, with how many. */
function RowStatus({ agent }: Readonly<{ agent: AgentProfileRow }>): ReactElement | null {
  const { attention, running } = agent.figures;
  useBusyChanges();
  if (!attention && !running) return null;
  const [open, word] = isAgentBusy(agent.id) ? ['running', 'Working'] : ['idle', 'Open'];
  return (
    <span className="proj-status">
      <span className={`proj-dot ${attention ? 'attention' : open}`} title={attention ? 'Needs input' : word} />
      <span className="proj-count">{attention || running}</span>
    </span>
  );
}

/** A click on a button of the row is the button's, not the row's. */
const alone = (run: (anchor: Element) => void) => (event: MouseEvent) => {
  event.stopPropagation();
  run(event.currentTarget);
};

const onEnter = (run: () => void) => (event: KeyboardEvent) => {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  run();
};

interface RowProps {
  agent: AgentProfileRow;
  isSelected: boolean;
  isOpen: boolean;
  onToggle: () => void;
}

function RowText({ agent }: Readonly<{ agent: AgentProfileRow }>): ReactElement {
  return (
    <span className="proj-text">
      <span className="proj-name-line">
        <span className="proj-name">{agent.name}</span>
        <CliIcon cli={agent.cli} size={11} />
        {agent.scheduled ? (
          <span className="agp-dim" title="On a schedule">
            <Icon svg={PICONS.clock(11)} />
          </span>
        ) : null}
      </span>
      <span className="proj-sub">{subOf(agent)}</span>
    </span>
  );
}

function AgentRow({ agent, isSelected, isOpen, onToggle }: Readonly<RowProps>): ReactElement {
  const open = (): void => openAgentPage(agent.id);
  const canStart = !whyNotStartable(agent);
  const busy = isStarting(useValue(startingSessions), agent.id);
  return (
    <div className={`proj-row agp-row${isSelected ? ' selected' : ''}${isOpen ? ' expanded' : ''}`} data-agent-id={agent.id} role="button" tabIndex={0} onClick={open} onKeyDown={onEnter(open)}>
      <button type="button" className="proj-expand" aria-expanded={isOpen} aria-label={`Sessions of ${agent.name}`} onClick={alone(onToggle)}>
        <Icon svg={PICONS.chevronRight(12)} />
      </button>
      <AgentMark icon={agent.icon} color={agent.color} size={28} />
      <RowText agent={agent} />
      <span className="proj-side agp-side">
        {canStart ? (
          <button type="button" className="agp-new" disabled={busy} title={`New session with ${agent.name}`} aria-label={`New session with ${agent.name}`} onClick={alone((anchor) => newSessionWithAgent(agent, anchor))}>
            <Icon svg={PICONS.plus(12)} />
          </button>
        ) : null}
        <RowStatus agent={agent} />
      </span>
    </div>
  );
}

function dotOf({ attention, running }: AgentSessionRow): string {
  if (attention) return ' needs-attention';
  return running ? ' running' : '';
}

function DrawerSession({ session }: Readonly<{ session: AgentSessionRow }>): ReactElement {
  const open = (): void => openAgentSession(session.sessionId);
  return (
    <div className={`pane-session${session.attention ? ' needs-attention' : ''}`} role="button" tabIndex={0} data-session-id={session.sessionId} onClick={open} onKeyDown={onEnter(open)}>
      <span className="pane-title">{sessionTitleOf(session)}</span>
      <div className="pane-meta">
        <span className={`session-status-dot pane-dot${dotOf(session)}`} />
        <span className="agp-tag">{projectName(session.projectId)}</span>
        {session.cli ? <CliIcon cli={session.cli} size={11} /> : null}
        <span>{sessionAge(session.startedAt)}</span>
      </div>
    </div>
  );
}

function Drawer({ agent }: Readonly<{ agent: AgentProfileRow }>): ReactElement {
  const { rows, total, isRead, error } = useAgentSessions(agent.id);
  return (
    <div className="proj-drawer">
      <div className="pane-scroll">
        <div className="pane-sec">
          <span className="pane-sec-title">Sessions</span> <span className="pane-sec-count">{total}</span>
        </div>
        {error ? <div className="pane-empty">{error}</div> : null}
        {isRead && !total && !error ? <div className="pane-empty">No session yet.</div> : null}
        {rows.slice(0, IN_DRAWER).map((session) => (
          <DrawerSession key={session.sessionId} session={session} />
        ))}
        {total > IN_DRAWER ? (
          <button type="button" className="pane-more" onClick={() => openAgentPage(agent.id, 'sessions')}>
            All {total} sessions
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function AgentEntry(props: Readonly<RowProps>): ReactElement {
  return (
    <>
      <AgentRow {...props} />
      {props.isOpen ? <Drawer agent={props.agent} /> : null}
    </>
  );
}
