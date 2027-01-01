// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a session: its chat and, while it does not run, what the desktop's page of a stopped session offers under
// it: Resume ("r", a key of the chat), Resume with options and Fork.
import type { Session } from '@axiboard/shared/remote/dto';
import { canFork, liveFromStates } from '@axiboard/shared/session-rows';
import { isList } from '@axiboard/shared/is-record';
import { useContext, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { useTheme } from '../../ui/theme';
import { PreferencesContext } from '../../ui/preferences';
import { sessionOf } from '../../ui/target';
import { ChatView } from './chat-view';
import { fork, resume, type Deps } from './session-actions';

/** The session, when it does not run; null while it runs, and for one the lists do not have. */
function useStopped(sessionId: string): Session | null {
  const loaded = useLoaded(
    `stopped:${sessionId}`,
    async (link) => {
      const states = await link.request('get-session-states');
      const state = liveFromStates(isList(states) ? states : [])[sessionId];
      // The lists are read only for one that does not run: there may be hundreds of sessions in them.
      if (state && !state.exited) return null;
      const folders = await link.request('get-projects', true);
      return folders.flatMap((folder) => folder.sessions).find((one) => one.sessionId === sessionId) ?? null;
    },
    ['projects-changed', 'process-exited', 'session-detected', 'session-forked'],
  );
  return loaded.data ?? null;
}

interface Action {
  readonly key: string;
  readonly hint: string;
  readonly text: string;
  /** For the status line. */
  readonly label: string;
  readonly run: () => void;
}

function useActions(session: Session): Action[] {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const deps: Deps = { link, dialogs, navigation, reload: () => undefined, preferences };
  const { sessionId } = session;
  const options = (): void => navigation.open('sessions.new', { sessionId, focusOn: { resume: sessionId } });
  const forked: Action = { key: 'shift+f', hint: 'F', text: 'Fork', label: 'fork', run: () => void fork(deps, session) };
  // "r" is the chat's own key: here a click does the same.
  const again: Action = { key: 'r', hint: 'r', text: session.archived ? 'Unarchive & resume' : 'Resume', label: 'resume', run: () => void resume(deps, session) };
  return [again, { key: 'o', hint: 'o', text: 'Resume with options…', label: 'options', run: options }, ...(canFork(session) ? [forked] : [])];
}

function Bar({ session, focused }: Readonly<{ session: Session; focused: boolean }>): ReactNode {
  const theme = useTheme();
  const actions = useActions(session);
  // The first one is the chat's.
  const keys: KeyBinding[] = actions.slice(1).map(({ key, label, run }) => ({ key, label, run }));
  useKeys(focused, keys);
  return (
    <box flexShrink={0} flexDirection="row" flexWrap="wrap" backgroundColor={theme.surface} paddingLeft={1}>
      <text flexShrink={0} fg={theme.warning}>
        {session.archived ? 'Archived' : 'Closed'}
      </text>
      {actions.map(({ key, hint, text, run }) => (
        <box key={key} flexShrink={0} paddingLeft={2} onMouseDown={run}>
          <text wrapMode="none" fg={theme.text}>
            <span fg={theme.accent}>{hint}</span>
            {` ${text}`}
          </text>
        </box>
      ))}
    </box>
  );
}

export function SessionPage(props: ViewProps): ReactNode {
  const session = useStopped(sessionOf(props.target));
  return <ChatView {...props} below={session ? <Bar session={session} focused={props.focused} /> : null} />;
}
