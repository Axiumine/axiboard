// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack, useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router';
import { useNavigationState, useRoute, type NavigationProp } from 'expo-router/react-navigation';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AsideForKeyboard } from '@/components/AsideForKeyboard';
import { AskReturn } from '@/components/agents/ask/AskReturn';
import { ContinueAt } from '@/components/agents/away/ContinueAt';
import { QualityBar, QualityButtons } from '@/components/agents/quality/QualityBar';
import { CHAT_COLUMN, ChatView } from '@/components/ChatView';
import { ChatComposer } from '@/components/composer/ChatComposer';
import { KeyboardSpacer } from '@/components/composer/KeyboardSpacer';
import { TerminalComposer } from '@/components/composer/TerminalComposer';
import { OfflineNote } from '@/components/session/OfflineNote';
import { PermissionAnswer } from '@/components/session/PermissionAnswer';
import { DiffBanner, NotRunning, SessionBody } from '@/components/session/SessionBody';
import { SessionHeader } from '@/components/session/SessionHeader';
import { useSessionData, useSessionView } from '@/components/session/useSessionData';
import { useChatAsked } from '@/agents/composer';
import { SessionActions } from '@/components/SessionActions';
import { TerminalView } from '@/components/TerminalView';
import { opensSplit } from '@/layout/carousel';
import { isDuoModel, useHinge } from '@/layout/hinge';
import { useScreenShown } from '@/layout/shown';
import { AreaWidth } from '@/layout/size';
import { parseSessionView } from '@/projects/tabs';
import { cliLabel, sessionSubtitle, sessionTitle, type Session } from '@/sessions/model';
import { useOpeningView } from '@/sessions/session-view';
import { useViewOverTurn } from '@/sessions/turn';
import { useViewing } from '@/sessions/viewing';
import { onTouch } from '@/shell/touch';
import { SessionSwipe } from '@/components/session/SessionSwipe';
import { SideBySide } from '@/components/session/SideBySide';
import { useBeside, useFitsBeside } from '@/split/useBeside';
import { useSplitMenu } from '@/split/useSplitMenu';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

/** One session: its conversation, its live terminal, and resume or fork when it is not running. */
export default function SessionScreen() {
  // Another session swiped to is this screen again, built anew: its own view, find bar and terminal.
  const [turn, setTurn] = useState(0);
  return <SessionPage key={turn} onTurn={() => setTurn(turn + 1)} />;
}

function SessionPage({ onTurn }: { onTurn: () => void }) {
  // `from=project`: opened on both screens from a project's Session tab, which One screen goes back to.
  const params = useLocalSearchParams<{ id: string; tab?: string; split?: string; from?: string; beside?: string }>();
  const data = useSessionData(params.id);
  const { sessionId, session, isTerminal, state, running, track, transcript, working, awaiting } = data;
  const [actions, setActions] = useState<Session | null>(null);
  const { opening, remember } = useOpeningView(params.id, parseSessionView(params.tab));
  const { view, showView: setView, terminalOpened } = useSessionView(opening);
  // The find bar of what is shown: another view closes it.
  const [finding, setFinding] = useState(false);
  const showView = useCallback(
    (next: typeof view) => {
      setFinding(false);
      setView(next);
    },
    [setView],
  );
  useChatAsked(
    sessionId,
    useCallback(() => showView('chat'), [showView]),
  );
  const canFind = (isTerminal ? 'terminal' : view) === 'chat' || running;
  // On a Surface Duo open across both screens, a session in front may take
  // both: the chat on the left, the terminal on the right (AppStack gives it
  // the whole window), when its menu's Split screen asks for it.
  const hinge = useHinge();
  const insets = useSafeAreaInsets();
  const route = useRoute();
  const navigation = useNavigation<NavigationProp<Record<string, { split?: string; id?: string; tab?: string; beside?: string }>>>();
  const place = useNavigationState((s) => {
    const at = s.routes.findIndex((r) => r.key === route.key);
    return { top: at === s.index };
  });
  const canSplit = isDuoModel() && !!hinge && place.top && !isTerminal;
  const split = canSplit && opensSplit(params);

  // While this screen is in front: another screen pushed on top, or going
  // back to it, changes what is on screen without unmounting it.
  const focused = useIsFocused();
  const beside = !!params.beside;
  // Side by side each column says what it shows.
  const touched = useViewing(sessionId, focused && !beside);
  const onScreen = useScreenShown();

  const resume = async () => {
    if (await data.launch('resume')) showView('terminal');
  };
  const fork = async () => {
    const id = await data.launch('fork');
    if (id) router.replace({ pathname: '/session/[id]', params: { id, tab: 'terminal' } });
  };

  // Opened on both screens from a project, one screen is the project's Session tab again.
  const toOneScreen = () => (params.from === 'project' ? router.back() : navigation.setParams({ split: '0' }));
  const splitOption = canSplit ? [{ label: split ? 'One screen' : 'Split screen', hint: split ? 'chat and terminal as tabs' : 'chat on the left, terminal on the right', onPress: () => (split ? toOneScreen() : navigation.setParams({ split: '1' })) }] : [];

  const showPane = useCallback(
    (id: string) => {
      showView('terminal');
      navigation.setParams({ id, tab: 'terminal' });
    },
    [navigation, showView],
  );
  const stepTo = (to: Session) => {
    navigation.setParams({ id: to.sessionId, tab: undefined });
    onTurn();
  };
  const splitMenu = useSplitMenu({ sessionId, onShow: showPane, inPalette: true });

  // Two sessions, one a side: this one and `beside`, where they fit (a Duo open across both screens, a wide tablet).
  const fitsBeside = useFitsBeside();
  // Side by side each column keeps its own.
  useViewOverTurn(fitsBeside && params.beside ? null : params.id, view, showView);
  const openBeside = (beside: string) => navigation.setParams({ split: '1', beside });
  const besideMenu = useBeside(sessionId, openBeside);

  const title = session ? sessionTitle(session) : 'Session';
  const subtitle = session ? sessionSubtitle(session, { track, state, working, awaiting }) : '';

  if (fitsBeside && params.beside) {
    const toOne = (id: string) => (params.from === 'project' && id === sessionId ? router.back() : navigation.setParams({ id, split: '0', beside: undefined }));
    return (
      <>
        <Stack.Screen options={{ title, headerShown: false }} />
        <SideBySide left={params.id} right={params.beside} shown={focused} onScreen={onScreen} onChange={({ left, right }) => navigation.setParams({ id: left, beside: right })} onSingle={toOne} />
      </>
    );
  }

  if (split && hinge) {
    return (
      <View style={[styles.screen, styles.row]} {...onTouch(touched)}>
        <Stack.Screen options={{ title, headerShown: false }} />
        <AreaWidth.Provider value={hinge.x}>
          <View style={{ width: hinge.x }}>
            <SessionHeader title={title} subtitle={subtitle} state={state} onMore={session && !data.gone ? () => setActions(session) : undefined} onFind={() => setFinding(!finding)} finding={finding} tab="chat" onTab={() => {}} showTabs={false} session={session} />
            <DiffBanner data={data} />
            <ContinueAt sessionId={sessionId} />
            <QualityBar sessionId={sessionId} noteOnly={ON_COMPUTER} />
            <View style={styles.body}>
              <ChatView
                sessionId={sessionId}
                cli={session ? cliLabel(session) : 'Claude'}
                items={transcript.items}
                error={transcript.error}
                state={state}
                loading={transcript.loading}
                cwd={session?.projectPath}
                earlier={transcript.earlier}
                loadingEarlier={transcript.loadingEarlier}
                onLoadEarlier={transcript.loadEarlier}
                findOpen={finding}
                onFindOpen={setFinding}
              />
            </View>
            <AskReturn sessionId={sessionId} />
            {running ? <PermissionAnswer sessionId={sessionId} /> : null}
            <OfflineNote />
            {running ? (
              <ChatComposer sessionId={sessionId} session={session} cli={session ? cliLabel(session) : 'Claude'} state={state} working={working} onOpenTerminal={() => {}} visible={onScreen} />
            ) : (
              <View style={styles.chatColumn}>
                <NotRunning data={data} onResume={resume} onFork={fork} />
              </View>
            )}
            <KeyboardSpacer />
          </View>
        </AreaWidth.Provider>
        <View style={{ width: hinge.width }} />
        {/* The terminal needs no title of its own: the chat's is on the left. */}
        <View style={[styles.body, { paddingTop: insets.top }]}>
          <View style={styles.body}>{running ? <TerminalView key={sessionId} sessionId={sessionId} cwd={session?.projectPath} /> : <Text style={styles.ended}>This session is not running.</Text>}</View>
          {running ? <TerminalComposer sessionId={sessionId} send={data.send} session={session} state={state} /> : null}
          <KeyboardSpacer />
        </View>
        <SessionActions session={actions} onClose={() => setActions(null)} extra={splitOption} />
      </View>
    );
  }

  return (
    <View style={styles.screen} {...onTouch(touched)}>
      <Stack.Screen options={{ title, headerShown: false }} />
      <AsideForKeyboard top>
        <SessionSwipe sessionId={sessionId} onStep={stepTo} beside={ON_COMPUTER ? null : <QualityButtons sessionId={sessionId} small />}>
          <SessionHeader
            title={title}
            subtitle={subtitle}
            state={state}
            onMore={session && !data.gone ? () => setActions(session) : undefined}
            onFind={canFind ? () => setFinding(!finding) : undefined}
            finding={finding}
            tab={isTerminal ? 'terminal' : view}
            onTab={(next) => {
              remember(next);
              showView(next);
            }}
            showTabs={!isTerminal}
            session={session}
          />
        </SessionSwipe>
      </AsideForKeyboard>
      <SessionBody banded data={data} view={view} onView={showView} terminalOpened={terminalOpened} onResume={resume} onFork={fork} onScreen={onScreen} findOpen={finding} onFindOpen={setFinding} onShowSession={showPane} />
      {splitMenu.sheet}
      <SessionActions session={actions} onClose={() => setActions(null)} extra={[...splitOption, ...besideMenu.options, ...splitMenu.options]} />
      {besideMenu.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1 },
  ended: { color: colors.textDim, fontSize: 15, textAlign: 'center', padding: spacing.xl },
  chatColumn: { width: '100%', maxWidth: CHAT_COLUMN, alignSelf: 'center' },
});
