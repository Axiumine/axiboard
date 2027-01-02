// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused } from 'expo-router';
import { useNavigationState, useRoute } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AsideForKeyboard } from '@/components/AsideForKeyboard';
import { QualityButtons } from '@/components/agents/quality/QualityBar';
import { ContextMeter, useContextUsage } from '@/components/ContextMeter';
import { BandActions, BandTitle } from '@/components/project/tabs/SessionBand';
import { SessionBody } from '@/components/session/SessionBody';
import { AboutSession } from '@/components/session/AboutSession';
import { SessionSwipe } from '@/components/session/SessionSwipe';
import { useSessionData, useSessionView } from '@/components/session/useSessionData';
import { useChatAsked } from '@/agents/composer';
import { SessionActions } from '@/components/SessionActions';
import { STATE_COLORS } from '@/components/SessionFacts';
import type { SessionsSegment } from '@/components/session/SessionHeader';
import { SessionsSwitchBar } from '@/components/sessions/SessionsSwitchBar';
import { useBeside } from '@/split/useBeside';
import { useSplit } from '@/split/useSplit';
import { useSplitMenu } from '@/split/useSplitMenu';
import { isDuoModel, useHinge } from '@/layout/hinge';
import { ON_COMPUTER } from '@/shell/words';
import type { SessionView } from '@/projects/tabs';
import { sessionSubtitle, sessionTitle, type Session, type SessionState } from '@/sessions/model';
import { useOpeningView } from '@/sessions/session-view';
import { useViewOverTurn } from '@/sessions/turn';
import { useViewing } from '@/sessions/viewing';
import { onTouch } from '@/shell/touch';
import { colors, spacing } from '@/theme';
import { SESSION_WINDOW, useSessionPopOut } from '@/windows/SessionPopOut';

type Props = {
  projectId: string;
  sessionId: string;
  /** What to show first, when the tab was opened on purpose (a new session opens on its terminal). */
  view: SessionView | undefined;
  /** Whether the Session tab is the one on screen. */
  active: boolean;
  /** The page header's ⋯ asked for this session's actions. */
  actionsOpen: boolean;
  onCloseActions: () => void;
  onProjectActions: () => void;
  /** The tab should show another session: a fork, or the id a new session got. */
  onSessionChange: (sessionId: string, view?: SessionView) => void;
  /** Show the cards of the project's sessions instead. */
  onShowCards: () => void;
  /** The switch chose the chat or the terminal. */
  onChooseView: () => void;
  /** Opens the session's actions from a button here; without it they are in the page's header. */
  onOpenActions?: () => void;
};

/**
 * The project's Session tab: the session opened in the project, under the
 * project's header and tabs, as on the desktop. A bar with Chat | Terminal |
 * Cards, its state and title, then the same chat or terminal as the session's
 * own screen. On a Surface Duo the header's ⋯ has Split screen, which opens it on
 * both screens (chat left, terminal right); One screen comes back here.
 */
export function SessionTab(props: Props) {
  const route = useRoute();
  // Split across both screens it is drawn there, in front of this page: not twice.
  const split = useNavigationState((s) => {
    const at = s.routes.findIndex((r) => r.key === route.key);
    return s.routes.slice(at + 1).some((r) => r.name === 'session/[id]' && (r.params as { id?: string } | undefined)?.id === props.sessionId);
  });
  // The panes of a split are one page: moving between them does not build it again.
  const { layout } = useSplit(props.sessionId);
  if (split) return <Text style={styles.away}>Open on both screens.</Text>;
  return <EmbeddedSession key={layout?.id ?? props.sessionId} {...props} />;
}

function EmbeddedSession({ projectId, onChooseView, sessionId, view: askedView, active, actionsOpen, onCloseActions, onProjectActions, onSessionChange, onShowCards, onOpenActions }: Props) {
  const { opening, remember } = useOpeningView(sessionId, askedView, projectId);
  const { view, showView: setView, terminalOpened } = useSessionView(opening);
  // The find bar of what is shown: another view closes it.
  const [finding, setFinding] = useState(false);
  const showView = useCallback(
    (next: SessionView) => {
      setFinding(false);
      setView(next);
    },
    [setView],
  );
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const follow = useCallback((next: string) => onSessionChange(next, viewRef.current), [onSessionChange]);
  const data = useSessionData(sessionId, follow);
  useChatAsked(
    data.sessionId,
    useCallback(() => showView('chat'), [showView]),
  );
  const context = useContextUsage(data.sessionId);
  const popOut = useSessionPopOut(data.sessionId);
  const { session, state, track, working, awaiting, isTerminal, running } = data;
  const canFind = (isTerminal ? 'terminal' : view) === 'chat' || running;
  // Asked again for a view (a resumed session opens on its terminal).
  useEffect(() => {
    if (askedView) setView(askedView);
  }, [askedView, setView]);
  // After the asked view: what a turn of the phone had on show goes before it.
  useViewOverTurn(sessionId, view, setView);

  // Read while on screen: the computer clears its unread and needs-you marks.
  const focused = useIsFocused();
  const shownId = data.sessionId;
  const touched = useViewing(shownId, focused && active);

  const hinge = useHinge();
  const canSplit = isDuoModel() && !!hinge && !isTerminal;
  const extra = canSplit ? [{ label: 'Split screen', hint: 'chat on the left, terminal on the right', onPress: () => router.push({ pathname: '/session/[id]', params: { id: shownId, split: '1', from: 'project' } }) }] : [];
  const showPane = useCallback(
    (id: string) => {
      setFinding(false);
      onSessionChange(id, 'terminal');
      setView('terminal');
    },
    [onSessionChange, setView],
  );
  const splitMenu = useSplitMenu({ sessionId: shownId, onShow: showPane, inPalette: active && focused });
  const besideMenu = useBeside(shownId, (beside) => router.push({ pathname: '/session/[id]', params: { id: shownId, split: '1', beside, from: 'project' } }));
  // A swipe on the header: another open session, on its own project's page.
  const stepTo = useCallback(
    (to: Session) => {
      if (to.projectId === projectId) onSessionChange(to.sessionId);
      else if (to.projectId) router.replace({ pathname: '/project/[id]', params: { id: to.projectId, tab: 'session', session: to.sessionId } });
      else router.push({ pathname: '/session/[id]', params: { id: to.sessionId } });
    },
    [projectId, onSessionChange],
  );
  // A terminal that ended, or a session the computer knows nothing of, has no actions: as on its own page.
  const over = data.gone || (data.unsaved && !running);
  useProjectActionsInstead(over, actionsOpen, onCloseActions, onProjectActions);
  // An archived session is not in the list the sheet reads; its id is enough for the sheet.
  // A computer's band opens the session's menu itself, where the page's header has the project's.
  const [menu, setMenu] = useState(false);
  const findInChat = ON_COMPUTER && view === 'chat' && canFind ? [{ label: finding ? 'Close find' : 'Find in chat', onPress: () => setFinding(!finding) }] : [];
  const sheetSession: Session | null = !over && (actionsOpen || menu) ? (session ?? { sessionId: shownId, projectPath: '', archived: 1 }) : null;

  const resume = async () => {
    if (await data.launch('resume')) showView('terminal');
  };
  const fork = async () => {
    const id = await data.launch('fork');
    if (id) onSessionChange(id, 'terminal');
  };

  const subtitle = session ? sessionSubtitle(session, { track, state, working, awaiting }) : '';
  const choose = (next: SessionsSegment) => {
    if (next === 'cards') {
      onShowCards();
      return;
    }
    if (!isTerminal) remember(next);
    onChooseView();
    showView(next);
  };
  const bar = { projectId, value: isTerminal ? ('terminal' as const) : view, plain: isTerminal, waiting: state === 'attention', onChange: choose };
  return (
    <View style={styles.fill} {...onTouch(touched)}>
      {ON_COMPUTER ? (
        <SessionsSwitchBar {...bar} trailing={<BandActions session={session} running={running} onAdd={splitMenu.add} onMore={over ? undefined : () => setMenu(true)} />}>
          <BandTitle sessionId={shownId} session={session} state={state} about={subtitle} />
        </SessionsSwitchBar>
      ) : (
        <AsideForKeyboard>
          <SessionSwipe sessionId={shownId} onStep={stepTo} beside={<QualityButtons sessionId={shownId} small />}>
            <SessionsSwitchBar {...bar}>
              <PhoneTitle session={session} state={state} subtitle={subtitle} />
              <ContextMeter usage={context} />
              {splitMenu.add && view === 'terminal' ? <BarButton icon="albums-outline" label="Add to split" onPress={splitMenu.add} /> : null}
              {popOut ? <BarButton icon="open-outline" label={SESSION_WINDOW} onPress={popOut} /> : null}
              {canFind ? <BarButton icon={finding ? 'close' : 'search-outline'} label={finding ? 'Close find' : 'Find'} onPress={() => setFinding(!finding)} /> : null}
              {onOpenActions ? <BarButton icon="ellipsis-horizontal" label="Session actions" onPress={onOpenActions} /> : null}
            </SessionsSwitchBar>
          </SessionSwipe>
          <AboutSession session={session} />
        </AsideForKeyboard>
      )}
      <SessionBody data={data} view={view} onView={showView} terminalOpened={terminalOpened} onResume={resume} onFork={fork} visible={active && focused} findOpen={finding} onFindOpen={setFinding} onShowSession={showPane} banded />
      {splitMenu.sheet}
      {besideMenu.sheet}
      <SessionActions
        session={sheetSession}
        onClose={() => {
          setMenu(false);
          onCloseActions();
        }}
        extra={[...findInChat, ...extra, ...besideMenu.options, ...splitMenu.options]}
        trailing={[{ label: 'Project actions…', onPress: onProjectActions }]}
      />
    </View>
  );
}

/**
 * The header's ⋯ asked for a menu there is none of: the project's actions open in its place. A menu that was open when
 * the session ended only closes, so no other one comes up under the finger.
 */
function useProjectActionsInstead(over: boolean, actionsOpen: boolean, onCloseActions: () => void, onProjectActions: () => void) {
  const wasOpen = useRef(false);
  useEffect(() => {
    const asked = !wasOpen.current;
    wasOpen.current = actionsOpen;
    if (!over || !actionsOpen) return;
    onCloseActions();
    if (asked) onProjectActions();
  }, [over, actionsOpen, onCloseActions, onProjectActions]);
}

/** A phone's bar: the state, and the title over what the session does. */
function PhoneTitle({ session, state, subtitle }: { session: Session | undefined; state: SessionState; subtitle: string }) {
  const title = session ? sessionTitle(session) : 'Session';
  const dot = STATE_COLORS[state];
  return (
    <>
      <View style={[styles.dot, { backgroundColor: dot, borderColor: state === 'idle' ? colors.textFaint : dot }]} />
      <View style={styles.titles} accessible accessibilityRole="header" accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </>
  );
}

function BarButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({ pressed }) => [styles.find, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={18} color={colors.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  find: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  titles: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  subtitle: { color: colors.textFaint, fontSize: 12, lineHeight: 16 },
  away: { color: colors.textFaint, fontSize: 15, textAlign: 'center', padding: spacing.xl },
});
