// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AskReturn } from '@/components/agents/ask/AskReturn';
import { ContinueAt } from '@/components/agents/away/ContinueAt';
import { QualityBar } from '@/components/agents/quality/QualityBar';
import { CHAT_COLUMN, ChatView } from '@/components/ChatView';
import { AttachDrop } from '@/components/composer/AttachDrop';
import { ChatComposer } from '@/components/composer/ChatComposer';
import { KeyboardSpacer } from '@/components/composer/KeyboardSpacer';
import { TerminalComposer } from '@/components/composer/TerminalComposer';
import { NotRunningCard } from '@/components/session/NotRunningCard';
import { OfflineNote } from '@/components/session/OfflineNote';
import { PermissionAnswer } from '@/components/session/PermissionAnswer';
import type { SessionData } from '@/components/session/useSessionData';
import { TerminalView } from '@/components/TerminalView';
import { SplitView } from '@/split/SplitView';
import { useSplit } from '@/split/useSplit';
import { baseName } from '@/files/computer-path';
import type { SessionView } from '@/projects/tabs';
import { canFork, cliLabel } from '@/sessions/model';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { LimitOffer } from '@/components/session-extras/LimitOffer';

/** The bar that says a change waits for review, and opens it. */
export function DiffBanner({ data }: { data: SessionData }) {
  const { waiting } = data;
  if (!waiting.length) return null;
  return (
    <Pressable onPress={() => router.push({ pathname: '/ide-diff', params: { diffId: waiting[0].diffId } })} style={styles.diffBanner} accessibilityRole="button">
      <Ionicons name="eye-outline" size={17} color={colors.attention} />
      <Text style={styles.diffBannerText} numberOfLines={1}>
        {waiting.length === 1 ? `Wants to change ${baseName(waiting[0].oldFilePath)}` : `${waiting.length} changes to review`} · Review
      </Text>
    </Pressable>
  );
}

/** Resume, options, fork: what a session that is not running offers. */
export function NotRunning({ data, onResume, onFork }: { data: SessionData; onResume: () => void; onFork: () => void }) {
  return (
    <NotRunningCard terminal={data.isTerminal} unsaved={data.unsaved} startable={data.startable} starting={data.starting} forkable={!data.session || canFork(data.session)} onResume={onResume} onOptions={() => router.push({ pathname: '/new', params: { mode: 'resume', sessionId: data.sessionId } })} onFork={onFork} />
  );
}

/** What writes to the session: its composer, or the card to resume it when it is not running. */
function Writing({ data, shown, onView, onScreen, onResume, onFork }: { data: SessionData; shown: SessionView; onView: (view: SessionView) => void; onScreen: boolean; onResume: () => void; onFork: () => void }) {
  const { sessionId, session, isTerminal, state, running, working, send } = data;
  return (
    <>
      {running && shown === 'terminal' ? <TerminalComposer sessionId={sessionId} send={send} session={session} state={state} placeholder={isTerminal ? 'Type a command…' : undefined} /> : null}
      {running && shown === 'chat' ? <ChatComposer sessionId={sessionId} session={session} cli={session ? cliLabel(session) : 'Claude'} state={state} working={working} onOpenTerminal={() => onView('terminal')} visible={onScreen} /> : null}
      {!running ? (
        <View style={shown === 'chat' && styles.chatColumn}>
          <NotRunning data={data} onResume={onResume} onFork={onFork} />
        </View>
      ) : null}
    </>
  );
}

/**
 * A session on one screen, under its header: the chat or the live terminal,
 * the composer that belongs to it, and resume or fork when it is not running.
 * `visible` false (a project tab out of sight) takes the terminal's focus away.
 * `onScreen` false (that, or another screen over it) closes the microphone.
 * `findOpen` shows the find bar of what is shown (chat or terminal);
 * `onFindOpen` is told when it closes or the terminal's own button toggles it.
 *
 * With `onShowSession` the page shows the split that holds the session, on a
 * computer (SplitView), in place of its terminal: the chat and what writes
 * belong to the pane with the keyboard. `splitWindow`: a session's own window
 * keeps splits of its own.
 */
export function SessionBody({
  data,
  view,
  onView,
  terminalOpened,
  onResume,
  onFork,
  visible = true,
  onScreen = visible,
  findOpen = false,
  onFindOpen,
  onShowSession,
  splitWindow,
  banded = false,
}: {
  data: SessionData;
  view: SessionView;
  onView: (view: SessionView) => void;
  terminalOpened: boolean;
  onResume: () => void;
  onFork: () => void;
  visible?: boolean;
  onScreen?: boolean;
  findOpen?: boolean;
  onFindOpen?: (open: boolean) => void;
  onShowSession?: (id: string) => void;
  splitWindow?: string;
  /** What there is to look at is shown over it: in a computer's band, or in the row of a phone's arrows. */
  banded?: boolean;
}) {
  const { sessionId, session, isTerminal, state, running, transcript } = data;
  const shown: SessionView = isTerminal ? 'terminal' : view;
  // Only a computer that had answered: one not reached yet has sent nothing to write about.
  const cut = useConnection((s) => s.offlineSince !== null);
  const { scope, layout } = useSplit(sessionId, splitWindow);
  const split = onShowSession ? layout : null;
  const terminalMounted = !split && running && (shown === 'terminal' || terminalOpened);
  // A split's panes are there while they are on screen: no terminal is live out of sight.
  const panes = split && shown === 'terminal' && visible;
  return (
    <>
      <DiffBanner data={data} />
      <LimitOffer session={session} />
      <ContinueAt sessionId={sessionId} />
      <QualityBar sessionId={sessionId} noteOnly={banded} />
      {running && !isTerminal && visible ? <AttachDrop sessionId={sessionId} /> : null}
      <View style={styles.body}>
        {panes && onShowSession ? <SplitView scope={scope} layout={split} focused={sessionId} onShow={onShowSession} visible={onScreen} findOpen={findOpen} onFindOpen={onFindOpen} /> : null}
        {terminalMounted ? (
          <View style={shown === 'terminal' ? styles.body : styles.behind} pointerEvents={shown === 'terminal' ? 'auto' : 'none'} importantForAccessibility={shown === 'terminal' ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={shown !== 'terminal'}>
            <TerminalView key={sessionId} sessionId={sessionId} visible={visible && shown === 'terminal'} cwd={session?.projectPath} findOpen={findOpen && shown === 'terminal'} onFindOpen={onFindOpen} />
          </View>
        ) : null}
        {shown === 'chat' ? (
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
            findOpen={findOpen}
            onFindOpen={onFindOpen}
            onOpenTerminal={() => onView('terminal')}
          />
        ) : null}
        {shown === 'terminal' && !running && !isTerminal && !split ? <Text style={styles.ended}>This session is not running.</Text> : null}
      </View>
      <AskReturn sessionId={sessionId} />
      {/* In a split every pane has its own of these two. */}
      {running && !isTerminal && onScreen && !panes ? (
        // On a computer the card over the chat stands in its column.
        <View style={ON_COMPUTER && shown === 'chat' && styles.chatColumn}>
          <PermissionAnswer sessionId={sessionId} onOpenTerminal={shown === 'chat' ? () => onView('terminal') : undefined} />
        </View>
      ) : null}
      {panes ? null : <OfflineNote />}
      {/* The bottom block rides on the keyboard; the body above shrinks. The
          terminal keys belong to the terminal: the chat has its own composer.
          When the session is not running, the card to resume it takes its place. */}
      {cut || (panes && !running) ? null : <Writing data={data} shown={shown} onView={onView} onScreen={onScreen} onResume={onResume} onFork={onFork} />}
      <KeyboardSpacer />
    </>
  );
}

const styles = StyleSheet.create({
  diffBanner: { height: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: 'rgba(224,160,80,0.14)', paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(224,160,80,0.28)' },
  diffBannerText: { flex: 1, color: colors.attention, fontSize: 15, fontWeight: '600' },
  // What lies over the chat ends with it, when the keyboard and the list of commands take its room.
  body: { flex: 1, overflow: 'hidden' },
  // The terminal out of sight, behind the chat: drawn nowhere, taking no touches.
  behind: { ...StyleSheet.absoluteFill, opacity: 0 },
  ended: { color: colors.textDim, fontSize: 15, textAlign: 'center', padding: spacing.xl },
  chatColumn: { width: '100%', maxWidth: CHAT_COLUMN, alignSelf: 'center' },
});
