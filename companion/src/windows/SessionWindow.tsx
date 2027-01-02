// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useChatAsked } from '@/agents/composer';
import { SessionBody } from '@/components/session/SessionBody';
import { SessionHeader } from '@/components/session/SessionHeader';
import { useSessionData, useSessionView } from '@/components/session/useSessionData';
import { SessionActions } from '@/components/SessionActions';
import { inFront, onFront } from '@/notifications/front';
import { useOpenSession } from '@/projects/open-session';
import type { SessionView } from '@/projects/tabs';
import { sessionSubtitle, sessionTitle } from '@/sessions/model';
import { useOpeningView } from '@/sessions/session-view';
import { useViewing } from '@/sessions/viewing';
import { ON_COMPUTER } from '@/shell/words';
import { onTouch } from '@/shell/touch';
import { useSplitMenu } from '@/split/useSplitMenu';
import { useConnection } from '@/store/connection';
import { colors } from '@/theme';
import { useSessionInWindow } from './session-windows';

/** On a computer this window has a connection of its own, and is looked at while it has the focus. Elsewhere the app says it for all. */
function useOwnForeground() {
  useEffect(() => {
    if (!ON_COMPUTER) return;
    const { setForeground } = useConnection.getState();
    setForeground(inFront());
    return onFront(setForeground);
  }, []);
}

/**
 * A session in a window of its own: its screen (src/app/session/[id].tsx), its
 * header with no way back. A fork opens in the main window, as all that a
 * window opens.
 */
export function SessionWindow({ sessionId: opened }: { sessionId: string }) {
  // The pane of the window's split that has the keyboard: the window's own session while it is not split.
  const [pane, setPane] = useState(opened);
  const data = useSessionData(pane);
  const { sessionId, session, isTerminal, state, running, track, working, awaiting } = data;
  const { opening, remember } = useOpeningView(opened, undefined);
  const { view, showView: setView, terminalOpened } = useSessionView(opening);
  const [finding, setFinding] = useState(false);
  const [actions, setActions] = useState(false);
  const openSession = useOpenSession();
  useSessionInWindow(sessionId);
  useOwnForeground();
  const touched = useViewing(sessionId, true);

  // The find bar of what is shown: another view closes it.
  const showView = (next: SessionView) => {
    setFinding(false);
    setView(next);
  };
  // Words put in this session's composer are read in its Chat.
  const showChat = useCallback(() => {
    setFinding(false);
    setView('chat');
    remember('chat');
  }, [setView, remember]);
  useChatAsked(sessionId, showChat);
  const shown = isTerminal ? 'terminal' : view;
  const resume = async () => {
    if (await data.launch('resume')) showView('terminal');
  };
  const fork = async () => {
    const id = await data.launch('fork');
    if (id) openSession(id, 'terminal');
  };
  const showPane = (id: string) => {
    setPane(id);
    showView('terminal');
  };
  const splitMenu = useSplitMenu({ sessionId, onShow: showPane, window: opened, inPalette: true });
  return (
    <View style={styles.fill} {...onTouch(touched)}>
      <SessionHeader
        back={false}
        title={session ? sessionTitle(session) : 'Session'}
        subtitle={session ? sessionSubtitle(session, { track, state, working, awaiting }) : ''}
        state={state}
        onMore={session && !data.gone ? () => setActions(true) : undefined}
        onFind={shown === 'chat' || running ? () => setFinding(!finding) : undefined}
        finding={finding}
        tab={shown}
        onTab={(next) => {
          remember(next);
          showView(next);
        }}
        showTabs={!isTerminal}
        session={session}
      />
      <SessionBody banded={ON_COMPUTER} data={data} view={view} onView={showView} terminalOpened={terminalOpened} onResume={resume} onFork={fork} findOpen={finding} onFindOpen={setFinding} onShowSession={showPane} splitWindow={opened} />
      {splitMenu.sheet}
      <SessionActions session={actions && session ? session : null} onClose={() => setActions(false)} extra={splitMenu.options} inWindow />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
});
