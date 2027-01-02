// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over a session's terminal and chat, as the desktop's header. A click on "⋯", or a right click anywhere on it,
// opens the session's actions, as ctrl+] m does; one on the limit of its CLI, what can be done at it (views/alerts); one
// on its agent, on what its branch changed or on its review, that screen.
import type { MouseEvent } from '@opentui/core';
import { cliLabel, sessionTitle, shownState, type Session, type ShownState } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { START_ONLY } from '../../../../src/common/other-clis';
import { useBranches } from '../../ui/branches';
import { useOfferedCommands } from '../../ui/command-registry';
import type { FrontProps, ViewTarget } from '../../ui/contract';
import type { LiveSessions } from '../../ui/live-sessions';
import { useShell } from '../../ui/hooks';
import { clicked, RIGHT_BUTTON } from '../../ui/mouse';
import { awaitedWords } from '../../ui/awaited';
import { STATE_MARKS } from '../../ui/sidebar-model';
import { sessionOf } from '../../ui/target';
import { useTheme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import { useWidth } from '../../ui/use-width';
import { useWaiting } from '../../ui/waiting';
import { useStore } from '../../ui/store';
import { useHeaderMarks, type HeaderMark } from '../agents/header-marks';
import { headerParts, type HeaderFacts } from './header-model';
import { useSession } from './session-front';

const MENU = ' ⋯ ';

interface Read {
  readonly data: LiveSessions;
  readonly session: Session | undefined;
  readonly target: ViewTarget;
  readonly branch: string | undefined;
}

/** What the session itself says: a new one may be in no list yet. A plain terminal has no CLI to name; one that runs a CLI the user added says how little is done with it. */
function ownFacts(session: Session | undefined): Pick<HeaderFacts, 'agent' | 'name' | 'cli'> {
  if (!session) return { agent: undefined, name: 'New session', cli: undefined };
  const plain = session.otherCli && START_ONLY;
  return { agent: session.agentName, name: sessionTitle(session), cli: session.type === 'terminal' ? plain : cliLabel(session) };
}

/** The state in words; one that awaits, or still runs something in the background, says what and for how long. */
function stateWords(state: ShownState, id: string, data: LiveSessions): string {
  const after = state === 'awaiting' || state === 'running' ? awaitedWords(id, data, Date.now()) : undefined;
  return after ?? (STATE_MARKS[state].words || 'stopped');
}

function factsOf({ data, session, target, branch }: Read): Omit<HeaderFacts, 'limit'> {
  const id = sessionOf(target);
  const live = data.live[id];
  const state = shownState(id, live, data.notices);
  const { mark, tone } = STATE_MARKS[state];
  const projectId = session?.projectId ?? target.projectId;
  return {
    mark,
    tone,
    words: stateWords(state, id, data),
    ...ownFacts(session),
    project: data.projects.find((project) => project.id === projectId)?.name,
    branch,
    context: live?.exited ? undefined : live?.context,
  };
}

/** The agent's name opens its page, as its mark does on the desktop. */
function AgentName({ part, agentId }: Readonly<{ part: { text: string } | undefined; agentId: string | undefined }>): ReactNode {
  const theme = useTheme();
  const { navigation } = useShell();
  if (!part) return null;
  const open = (): void => {
    // A session may keep the name of an agent it has no id of.
    if (agentId) navigation.open('agents.page', { focusOn: { id: agentId } });
  };
  return <text flexShrink={0} fg={theme.muted} onMouseDown={clicked(open)}>{` ${part.text} ·`}</text>;
}

/** The words of the line that are pressed on their own. */
function Marks({ parts, marks }: Readonly<{ parts: readonly { id: string; text: string }[]; marks: readonly HeaderMark[] }>): ReactNode {
  const theme = useTheme();
  return marks.flatMap((mark) => parts.filter(({ id }) => id === mark.id).map(({ id, text }) => <text key={id} flexShrink={0} fg={colorOf(theme, mark.tone)} onMouseDown={clicked(mark.press)}>{` ${text}`}</text>));
}

export function SessionHeader({ target, data }: FrontProps): ReactNode {
  const theme = useTheme();
  const commands = useOfferedCommands();
  const { ref, width, measure } = useWidth();
  const { session } = useSession(data, sessionOf(target));
  const folder = session?.projectPath ?? target.folder ?? '';
  const branch = useBranches([folder])[folder] || undefined;
  const chip = useStore(useWaiting().chips)['limit'];
  const marks = useHeaderMarks(session);
  const parts = headerParts({ ...factsOf({ data, session, target, branch }), limit: chip?.text, marks }, width - MENU.length - 1);
  // The state stands at the right end, beside the actions, as on the desktop; the limit before it.
  const isApart = ({ id }: { id: string }): boolean => id === 'state' || id === 'limit' || id === 'agent' || marks.some((mark) => mark.id === id);
  const limit = parts.find(({ id }) => id === 'limit');
  const menu = (): void => commands.find((command) => command.id === 'session-menu')?.run();
  const press = (event: MouseEvent): void => {
    if (event.button === RIGHT_BUTTON) menu();
  };
  const open = (event: MouseEvent): void => {
    // The line under the button would open the menu again.
    event.stopPropagation();
    menu();
  };
  return (
    <box ref={ref} onSizeChange={measure} height={1} flexShrink={0} flexDirection="row" backgroundColor={theme.surface} onMouseDown={press}>
      <AgentName part={parts.find(({ id }) => id === 'agent')} agentId={session?.agentId} />
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden" paddingLeft={1}>
        <text wrapMode="none" truncate fg={theme.muted}>
          {parts
            .filter((part) => !isApart(part))
            .map(({ id, text, tone }, at) => (
              <span key={id}>
                {at ? ' · ' : ''}
                <span fg={colorOf(theme, tone)}>{text}</span>
              </span>
            ))}
        </text>
      </box>
      <Marks parts={parts} marks={marks} />
      {chip && limit ? <text flexShrink={0} fg={colorOf(theme, limit.tone)} onMouseDown={clicked(chip.press)}>{` ${limit.text}`}</text> : null}
      {parts
        .filter(({ id }) => id === 'state')
        .map(({ id, text, tone }) => (
          <text key={id} flexShrink={0} fg={colorOf(theme, tone)}>{` ${text}`}</text>
        ))}
      <box flexShrink={0} onMouseDown={open}>
        <text fg={theme.muted}>{MENU}</text>
      </box>
    </box>
  );
}
