// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over a session's terminal and chat, as the desktop's header. A click on "⋯", or a right click anywhere on it,
// opens the session's actions, as ctrl+] m does.
import type { MouseEvent } from '@opentui/core';
import { cliLabel, rowState, sessionTitle, type Session } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { useBranches } from '../../ui/branches';
import { useOfferedCommands } from '../../ui/command-registry';
import type { FrontProps, ViewTarget } from '../../ui/contract';
import type { LiveSessions } from '../../ui/live-sessions';
import { RIGHT_BUTTON } from '../../ui/mouse';
import { STATE_MARKS } from '../../ui/sidebar-model';
import { sessionOf } from '../../ui/target';
import { useTheme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import { useWidth } from '../../ui/use-width';
import { headerParts, type HeaderFacts } from './header-model';
import { useSession } from './session-front';

const MENU = ' ⋯ ';

interface Read {
  readonly data: LiveSessions;
  readonly session: Session | undefined;
  readonly target: ViewTarget;
  readonly branch: string | undefined;
}

/** What the session itself says: a new one may be in no list yet. A plain terminal has no CLI to name. */
function ownFacts(session: Session | undefined): Pick<HeaderFacts, 'agent' | 'name' | 'cli'> {
  if (!session) return { agent: undefined, name: 'New session', cli: undefined };
  return { agent: session.agentName, name: sessionTitle(session), cli: session.type === 'terminal' ? undefined : cliLabel(session) };
}

function factsOf({ data, session, target, branch }: Read): HeaderFacts {
  const id = sessionOf(target);
  const live = data.live[id];
  const { mark, tone, words } = STATE_MARKS[rowState(id, live, data.notices)];
  const projectId = session?.projectId ?? target.projectId;
  return {
    mark,
    tone,
    words: words || 'stopped',
    ...ownFacts(session),
    project: data.projects.find((project) => project.id === projectId)?.name,
    branch,
    context: live?.exited ? undefined : live?.context,
  };
}

export function SessionHeader({ target, data }: FrontProps): ReactNode {
  const theme = useTheme();
  const commands = useOfferedCommands();
  const { ref, width, measure } = useWidth();
  const { session } = useSession(data, sessionOf(target));
  const folder = session?.projectPath ?? target.folder ?? '';
  const branch = useBranches([folder])[folder] || undefined;
  const parts = headerParts(factsOf({ data, session, target, branch }), width - MENU.length - 1);
  // The state stands at the right end, beside the actions, as on the desktop.
  const isState = ({ id }: { id: string }): boolean => id === 'state';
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
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden" paddingLeft={1}>
        <text wrapMode="none" truncate fg={theme.muted}>
          {parts
            .filter((part) => !isState(part))
            .map(({ id, text, tone }, at) => (
              <span key={id}>
                {at ? ' · ' : ''}
                <span fg={colorOf(theme, tone)}>{text}</span>
              </span>
            ))}
        </text>
      </box>
      {parts.filter(isState).map(({ id, text, tone }) => (
        <text key={id} flexShrink={0} fg={colorOf(theme, tone)}>{` ${text}`}</text>
      ))}
      <box flexShrink={0} onMouseDown={open}>
        <text fg={theme.muted}>{MENU}</text>
      </box>
    </box>
  );
}
