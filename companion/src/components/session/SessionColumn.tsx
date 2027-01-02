// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useChatAsked } from '@/agents/composer';
import { SessionBody } from '@/components/session/SessionBody';
import { SessionHeader } from '@/components/session/SessionHeader';
import { useSessionData, useSessionView } from '@/components/session/useSessionData';
import { SessionActions } from '@/components/SessionActions';
import type { SheetOption } from '@/components/Sheet';
import type { SessionView } from '@/projects/tabs';
import { sessionSubtitle, sessionTitle } from '@/sessions/model';
import { useOpeningView } from '@/sessions/session-view';
import { useViewOverTurn } from '@/sessions/turn';
import { useViewing } from '@/sessions/viewing';
import { ON_COMPUTER } from '@/shell/words';
import { onTouch } from '@/shell/touch';

/** One of two sessions side by side: its header, Chat or Terminal, and what writes to it, all its own. */
export function SessionColumn({
  id,
  back,
  shown,
  onScreen,
  options,
  onOpen,
  onIdChange,
}: {
  id: string;
  /** Whether its header has Back: the first column's only. */
  back: boolean;
  /** The screen is in front. */
  shown: boolean;
  onScreen: boolean;
  /** What its menu offers first. */
  options: SheetOption[];
  /** A fork: it takes this column. */
  onOpen: (id: string) => void;
  onIdChange: (id: string) => void;
}) {
  const data = useSessionData(id, onIdChange);
  const { sessionId, session, isTerminal, state, running, track, working, awaiting } = data;
  const { opening, remember } = useOpeningView(id, undefined);
  const { view, showView: setView, terminalOpened } = useSessionView(opening);
  useViewOverTurn(id, view, setView);
  const [finding, setFinding] = useState(false);
  const [actions, setActions] = useState(false);
  const showView = useCallback(
    (next: SessionView) => {
      setFinding(false);
      setView(next);
    },
    [setView],
  );
  useChatAsked(
    sessionId,
    useCallback(() => showView('chat'), [showView]),
  );
  const touched = useViewing(sessionId, shown);
  const resume = async () => {
    if (await data.launch('resume')) showView('terminal');
  };
  const fork = async () => {
    const forked = await data.launch('fork');
    if (forked) onOpen(forked);
  };
  return (
    <View style={styles.fill} {...onTouch(touched)}>
      <SessionHeader
        back={back}
        title={session ? sessionTitle(session) : 'Session'}
        subtitle={session ? sessionSubtitle(session, { track, state, working, awaiting }) : ''}
        state={state}
        onMore={session && !data.gone ? () => setActions(true) : undefined}
        onFind={(isTerminal ? 'terminal' : view) === 'chat' || running ? () => setFinding(!finding) : undefined}
        finding={finding}
        tab={isTerminal ? 'terminal' : view}
        onTab={(next) => {
          remember(next);
          showView(next);
        }}
        showTabs={!isTerminal}
        session={session}
      />
      <SessionBody banded={ON_COMPUTER} data={data} view={view} onView={showView} terminalOpened={terminalOpened} onResume={resume} onFork={fork} onScreen={onScreen} findOpen={finding} onFindOpen={setFinding} />
      <SessionActions session={actions && session ? session : null} onClose={() => setActions(false)} extra={options} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
