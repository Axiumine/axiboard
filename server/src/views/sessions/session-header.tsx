// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over a session's terminal and chat, as the desktop's header. A click on "⋯", or a right click anywhere on it,
// opens the session's actions, as ctrl+] m does; one on the limit of its CLI, what can be done at it (views/alerts).
import type { MouseEvent } from '@opentui/core';
import { cliLabel, rowState, sessionTitle, type Session } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { useBranches } from '../../ui/branches';
import { useOfferedCommands } from '../../ui/command-registry';
import type { FrontProps, ViewTarget } from '../../ui/contract';
import type { LiveSessions } from '../../ui/live-sessions';
import { clicked, RIGHT_BUTTON } from '../../ui/mouse';
import { STATE_MARKS } from '../../ui/sidebar-model';
import { sessionOf } from '../../ui/target';
import { useTheme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import { useWidth } from '../../ui/use-width';
import { useWaiting } from '../../ui/waiting';
import { useStore } from '../../ui/store';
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

function factsOf({ data, session, target, branch }: Read): Omit<HeaderFacts, 'limit'> {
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
  const chip = useStore(useWaiting().chips)['limit'];
  const parts = headerParts({ ...factsOf({ data, session, target, branch }), limit: chip?.text }, width - MENU.length - 1);
  // The state stands at the right end, beside the actions, as on the desktop; the limit before it.
  const isApart = ({ id }: { id: string }): boolean => id === 'state' || id === 'limit';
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
