// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab of a project: the session opened in it, or the cards of them all.
import { StyleSheet, View } from 'react-native';

import { SessionTab } from '@/components/project/tabs/SessionTab';
import { wasTerminal } from '@/components/session/useSessionData';
import { OverviewPage } from '@/components/sessions/OverviewPage';
import { SessionList } from '@/components/sessions/SessionList';
import { SessionsSwitchBar } from '@/components/sessions/SessionsSwitchBar';
import { useCardsPage } from '@/components/sessions/useCardsPage';
import { projectSessions, type Project } from '@/projects/model';
import { rowState } from '@/sessions/model';
import { useOpeningView } from '@/sessions/session-view';
import { useConnection } from '@/store/connection';
import type { ProjectNav } from './useProjectTab';

type Props = {
  project: Project;
  nav: ProjectNav;
  /** Whether the tab is the one on screen. */
  active: boolean;
  actionsOpen: boolean;
  onCloseActions: () => void;
  onProjectActions: () => void;
  /** Opens the session's actions from a button here; without it they are in the page's header. */
  onOpenActions?: () => void;
};

export function SessionsPane({ project, nav, active, actionsOpen, onCloseActions, onProjectActions, onOpenActions }: Props) {
  const { id } = project;
  const { sessionId, mode, showMode, view, chooseView, openSession } = nav;
  const cardsPage = useCardsPage(id);
  const isWaiting = useConnection((s) => !!sessionId && rowState(sessionId, s.live[sessionId], s.notices) === 'attention');
  const { remember } = useOpeningView(sessionId ?? '', view, id);
  const isPlain = projectSessions(project).find((x) => x.sessionId === sessionId)?.type === 'terminal' || wasTerminal(sessionId ?? '');
  if (mode !== 'cards' && sessionId) {
    return <SessionTab projectId={id} sessionId={sessionId} view={view} active={active} actionsOpen={actionsOpen} onCloseActions={onCloseActions} onProjectActions={onProjectActions} onSessionChange={openSession} onShowCards={() => showMode('cards')} onChooseView={chooseView} onOpenActions={onOpenActions} />;
  }
  return (
    <View style={styles.pane}>
      <SessionsSwitchBar
        projectId={id}
        value="cards"
        only={!sessionId}
        plain={isPlain}
        waiting={isWaiting}
        onChange={(next) => {
          if (next === 'cards') return;
          if (!isPlain) remember(next);
          chooseView();
          showMode('session');
        }}
      />
      {cardsPage ? <OverviewPage projectId={id} /> : <SessionList projectId={id} />}
    </View>
  );
}

const styles = StyleSheet.create({ pane: { flex: 1 } });
