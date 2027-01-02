// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ListViewToken, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { useAskMessageOptions } from '@/agents/ask/useAskMessageOptions';
import { chatRegExp, findInRows, locate, marksByText, rowHits, startIndex, stepIndex, type ChatFindOptions, type ChatMatch } from '@/chat/chat-find';
import { mono } from '@/components/chat/ChatMarkdown';
import { ChatFindContext } from '@/components/chat/FindMarks';
import { ImageViewer } from '@/components/chat/ImageViewer';
import { LoadEarlier } from '@/components/chat/LoadEarlier';
import { AssistantMessage, CommandChip, CompactSummary, NoticeLine, TimeSeparator, UserBubble } from '@/components/chat/MessageRows';
import { genUiOf } from '@axiboard/shared/chat/genui';
import { ChatSessionContext, GenUiCard } from '@/components/chat/GenUiCard';
import { OpenFileProvider } from '@/components/chat/OpenFile';
import { PlanCard } from '@/components/chat/PlanCard';
import { PromptArrows } from '@/components/chat/PromptArrows';
import { withShortPaths } from '@/chat/short-paths';
import { OpenTerminalContext, QuestionCard, useQuestionCards } from '@/components/chat/QuestionCard';
import { SessionKeysContext, useSessionKeys } from '@/components/chat/SessionKeys';
import { ThinkingRow, ToolGroup, ToolRow } from '@/components/chat/ToolRows';
import { FindBar } from '@/components/files/FindBar';
import { Sheet } from '@/components/Sheet';
import { useAreaWidth } from '@/layout/size';
import { useMinute } from '@/projects/queries';
import { groupTools, withSeparators, type ChatRow } from '@axiboard/shared/chat/chat-groups';
import { planOf } from '@axiboard/shared/chat/file-refs';
import { questionsOf } from '@axiboard/shared/chat/questions';
import type { FindOptions, FindResult } from '@/editor/bridge';
import type { FindTarget } from '@/files/find';
import type { SessionState } from '@/sessions/model';
import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { colors, spacing } from '@/theme';

/** On a wide window the conversation is a centered column this wide. */
export const CHAT_COLUMN = 760;
const PADDING = spacing.lg;
// Scrolled up further than this (from the newest message): offer the way back.
const AWAY = 400;
const JUMP_HEIGHT = 44;
// Any of a row on screen counts (a message can be taller than the screen).
const VIEWABILITY = { itemVisiblePercentThreshold: 1 };
// iOS cannot show a sheet while the previous one is still sliding away.
const AFTER_SHEET_MS = Platform.OS === 'ios' ? 450 : 0;
const NO_FOLDS: ReadonlySet<string> = new Set();

type ChatQuery = { text: string; options: ChatFindOptions };
type ChatSearch = { matches: ChatMatch[]; limited: boolean; error: string };

/** The matches of the find's query in the rows (reading order), or what is wrong with its pattern. */
function searchRows(rows: readonly ChatRow[], query: ChatQuery | null, cards: boolean): ChatSearch | null {
  if (!query) return null;
  try {
    return { ...findInRows(rows, chatRegExp(query.text, query.options), undefined, cards), error: '' };
  } catch (err) {
    return { matches: [], limited: false, error: (err as Error).message };
  }
}

type RowProps = {
  row: ChatRow;
  width: number;
  bubble: number;
  /** The session works / works or waits (only passed to the running row, so the others stay put). */
  busy: boolean;
  active: boolean;
  /** A question of the agent shows as a card. */
  cards: boolean;
  /** It, or a plan, is still to answer, and the session runs. */
  waiting: boolean;
  /** Of those still to answer, the one the CLI's prompt shows. */
  next: boolean;
  onLongPress: (text: string) => void;
};

function sameRow(a: RowProps, b: RowProps) {
  if (a.width !== b.width || a.bubble !== b.bubble || a.busy !== b.busy || a.active !== b.active || a.cards !== b.cards || a.waiting !== b.waiting || a.next !== b.next || a.onLongPress !== b.onLongPress) return false;
  const x = a.row;
  const y = b.row;
  if (x.kind === 'time') return y.kind === 'time' && x.label === y.label;
  if (x.kind === 'item') return y.kind === 'item' && x.item === y.item && x.running === y.running;
  return y.kind === 'tools' && x.running === y.running && x.summary === y.summary && x.items.length === y.items.length && x.items.every((item, i) => item === y.items[i]);
}

const Row = memo(function Row({ row, width, bubble, busy, active, cards, waiting, next, onLongPress }: RowProps) {
  if (row.kind === 'time')
    return (
      <View style={styles.timeRow}>
        <TimeSeparator label={row.label} />
      </View>
    );
  if (row.kind === 'tools') {
    return (
      <View style={styles.groupRow}>
        <ToolGroup id={row.id} items={row.items} summary={row.summary} running={row.running} active={active} busy={busy} width={width} />
      </View>
    );
  }
  const item = row.item;
  switch (item.kind) {
    case 'user':
      return (
        <View style={styles.messageRow}>
          <UserBubble item={item} maxWidth={bubble} onLongPress={onLongPress} />
        </View>
      );
    case 'assistant':
      return (
        <View style={styles.messageRow}>
          <AssistantMessage item={item} width={width} onLongPress={onLongPress} />
        </View>
      );
    case 'command':
      return (
        <View style={styles.messageRow}>
          <CommandChip item={item} onLongPress={onLongPress} />
        </View>
      );
    case 'compact':
      return (
        <View style={styles.messageRow}>
          <CompactSummary item={item} width={width} onLongPress={onLongPress} />
        </View>
      );
    case 'notice':
      return (
        <View style={styles.groupRow}>
          <NoticeLine item={item} width={width} onLongPress={onLongPress} />
        </View>
      );
    case 'thinking':
      return <ThinkingRow id={item.id} text={item.text} />;
    case 'tool': {
      const ui = genUiOf(item);
      if (ui)
        return (
          <View style={styles.messageRow}>
            <GenUiCard ui={ui} />
          </View>
        );
      const plan = planOf(item);
      if (plan)
        return (
          <View style={styles.messageRow}>
            <PlanCard tool={item} plan={plan} waiting={(!!row.running && active) || waiting} next={next} width={width} onLongPress={onLongPress} />
          </View>
        );
      const questions = cards ? questionsOf(item) : null;
      if (questions)
        return (
          <View style={styles.messageRow}>
            <QuestionCard tool={item} questions={questions} waiting={waiting} next={next} />
          </View>
        );
      return <ToolRow tool={item} running={row.running && busy} width={width} />;
    }
  }
}, sameRow);

/**
 * The conversation, newest at the bottom: messages, tool calls folded into
 * groups, the time after a pause. It stays on the newest message while it
 * is in view; scrolled up, a chip leads back. A long press copies a message.
 * `loading` while the transcript is on its way: a spinner, not "No messages".
 * `earlier` messages come before the oldest one here: once that one is in
 * view, a button loads some (`onLoadEarlier`). The button is at the bottom,
 * where there is room to slide up from it.
 * Files it mentions open, relative paths from the session's folder `cwd`.
 * `onOpenTerminal` leads from a question of the agent to its terminal; with
 * the name of its CLI, `cli`, a question and a plan are answered in their cards.
 *
 * `findOpen` shows the find bar over it (`onFindOpen(false)` closes it): the
 * query with Match Case, Whole Word and Regex, in all the rows' text, the
 * folded too (chat-find). Going to a match opens the folds around it, which
 * stay open, scrolls to its row and marks it.
 */
export function ChatView({
  sessionId = null,
  cli,
  items,
  error,
  state,
  loading = false,
  cwd,
  earlier = 0,
  loadingEarlier = false,
  onLoadEarlier,
  findOpen = false,
  onFindOpen,
  onOpenTerminal,
}: {
  sessionId?: string | null;
  cli?: string;
  items: ChatItem[];
  error: string;
  state: SessionState;
  loading?: boolean;
  cwd?: string;
  earlier?: number;
  loadingEarlier?: boolean;
  onLoadEarlier?: (count: number) => void;
  findOpen?: boolean;
  onFindOpen?: (open: boolean) => void;
  onOpenTerminal?: () => void;
}) {
  const areaWidth = useAreaWidth();
  const width = Math.min(areaWidth, CHAT_COLUMN) - PADDING * 2;
  const bubble = Math.min(Math.round(width * 0.88), 560);
  const now = useMinute();
  const cards = useQuestionCards();
  const typeAnswer = useSessionKeys(sessionId, cli);
  // Reading order (the find's), and the list's: inverted, the newest row first.
  const forward = useMemo(() => withSeparators(groupTools(withShortPaths(items, cwd), cards), now), [items, cwd, now, cards]);
  const rows = useMemo(() => [...forward].reverse(), [forward]);
  const busy = state === 'busy';
  const active = busy || state === 'attention';

  const list = useRef<FlatList<ChatRow>>(null);
  const awayRef = useRef(false);
  const [away, setAway] = useState(false);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > AWAY;
    if (next !== awayRef.current) {
      awayRef.current = next;
      setAway(next);
    }
  }, []);

  // The oldest row's id while it is in view. Asked of the rows, not of how far
  // the list is scrolled: it lays its rows out as they come, so its end moves.
  const oldest = rows.length ? rows[rows.length - 1].id : null;
  const oldestRef = useRef(oldest);
  useEffect(() => {
    oldestRef.current = oldest;
  }, [oldest]);
  const [oldestSeen, setOldestSeen] = useState<string | null>(null);
  // The rows on screen: a new find starts at a match in one of them.
  const shownRows = useRef<ReadonlySet<string>>(NO_FOLDS);
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const id = oldestRef.current;
    shownRows.current = new Set(viewableItems.map((v) => String(v.key)));
    setOldestSeen(viewableItems.some((v) => v.key === id) ? id : null);
  }, []);
  const atOldest = oldest === null || oldestSeen === oldest;

  // The find: its query, the current match (kept by what it is, so new
  // messages do not move it), the folds it opened and the row to scroll to.
  const [query, setQuery] = useState<ChatQuery | null>(null);
  const [current, setCurrent] = useState<{ match: ChatMatch; index: number } | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(NO_FOLDS);
  const [reveal, setReveal] = useState<{ row: string; at: number } | null>(null);
  const search = useMemo(() => searchRows(forward, query, cards), [forward, query, cards]);
  const index = search ? locate(search.matches, current?.match ?? null, current?.index ?? 0) : -1;
  const latest = useRef({ forward, rows, search, index, cards });
  useEffect(() => {
    latest.current = { forward, rows, search, index, cards };
  });

  const go = useCallback((matches: readonly ChatMatch[], at: number) => {
    const match = matches[at];
    if (!match) {
      setCurrent(null);
      return;
    }
    setCurrent({ match, index: at });
    if (match.folds.length) setOpened((prev) => (match.folds.every((id) => prev.has(id)) ? prev : new Set([...prev, ...match.folds])));
    setReveal({ row: match.row, at: Date.now() });
  }, []);
  const findTarget = useMemo<{ current: FindTarget }>(
    () => ({
      current: {
        find(text: string, options: FindOptions) {
          if (!text) {
            setQuery(null);
            setCurrent(null);
            return;
          }
          const next = { text, options: { matchCase: options.matchCase, wholeWord: options.wholeWord, isRegex: options.isRegex } };
          setQuery(next);
          const found = searchRows(latest.current.forward, next, latest.current.cards);
          if (found) go(found.matches, startIndex(found.matches, shownRows.current));
        },
        findNext(direction: 1 | -1) {
          const { search: now, index: at } = latest.current;
          if (now?.matches.length) go(now.matches, stepIndex(now.matches.length, at, direction));
        },
        clearFind() {
          setQuery(null);
          setCurrent(null);
        },
      },
    }),
    [go],
  );
  const found: FindResult | null = search ? { count: search.matches.length, current: index + 1, limited: search.limited, error: search.error || undefined } : null;
  const marks = useMemo(() => marksByText(search?.matches ?? [], index), [search, index]);
  const hits = useMemo(() => rowHits(search?.matches ?? [], index), [search, index]);
  const findContext = useMemo(() => ({ opened, marks }), [opened, marks]);

  // To the current match's row, once its folds are open.
  useEffect(() => {
    if (!reveal) return;
    const at = latest.current.rows.findIndex((row) => row.id === reveal.row);
    if (at < 0) return;
    const frame = requestAnimationFrame(() => list.current?.scrollToIndex({ index: at, viewPosition: 0.5, animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  const [menu, setMenu] = useState<string | null>(null);
  const [selecting, setSelecting] = useState<string | null>(null);
  const onLongPress = useCallback((text: string) => setMenu(text), []);
  const askOptions = useAskMessageOptions(sessionId);

  return (
    <OpenFileProvider cwd={cwd}>
      <ChatSessionContext.Provider value={sessionId}>
        <ChatFindContext.Provider value={findContext}>
          <OpenTerminalContext.Provider value={onOpenTerminal}>
            <SessionKeysContext.Provider value={typeAnswer}>
              <View style={styles.container}>
                {findOpen ? <FindBar target={findTarget} result={found} placeholder="Find in chat" onClose={() => onFindOpen?.(false)} /> : null}
                {error ? <Text style={styles.error}>{error}</Text> : null}
                {loading && !rows.length ? (
                  <View style={styles.loading} accessibilityLiveRegion="polite">
                    <ActivityIndicator size="large" color={colors.accent} />
                    <Text style={styles.loadingText}>Loading the conversation…</Text>
                  </View>
                ) : (
                  <FlatList
                    ref={list}
                    data={rows}
                    inverted
                    keyExtractor={(row) => row.id}
                    renderItem={({ item: row }) => (
                      <View style={[styles.column, { width }]}>
                        {hits.has(row.id) ? <View style={[styles.hit, hits.get(row.id) === 'active' && styles.hitActive]} pointerEvents="none" /> : null}
                        <Row
                          row={row}
                          width={width}
                          bubble={bubble}
                          busy={row.kind !== 'time' && row.running ? busy : false}
                          active={row.kind !== 'time' && row.running ? active : false}
                          cards={cards}
                          waiting={row.kind === 'item' && !!row.open && state !== 'idle'}
                          next={row.kind === 'item' && !!row.next}
                          onLongPress={onLongPress}
                        />
                      </View>
                    )}
                    extraData={hits}
                    // Rows differ in height: a row not drawn yet (the find's) is reached in two steps.
                    onScrollToIndexFailed={({ index: at, averageItemLength }) => {
                      list.current?.scrollToOffset({ offset: averageItemLength * at, animated: false });
                      setTimeout(() => list.current?.scrollToIndex({ index: at, viewPosition: 0.5, animated: true }), 120);
                    }}
                    contentContainerStyle={styles.list}
                    // With messages before these, "none yet" would be wrong: the line above says how many.
                    ListEmptyComponent={earlier ? undefined : <Text style={styles.empty}>No messages yet.</Text>}
                    // The list is upside down: its footer is the top, above the oldest message shown.
                    ListFooterComponent={
                      earlier ? (
                        <Text style={styles.earlier}>
                          {earlier} earlier {earlier === 1 ? 'message is' : 'messages are'} not shown here.
                        </Text>
                      ) : undefined
                    }
                    onViewableItemsChanged={onViewable}
                    viewabilityConfig={VIEWABILITY}
                    onScroll={onScroll}
                    scrollEventThrottle={100}
                    // Stay on the newest message when one arrives, unless scrolled up to read.
                    maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 80 }}
                    keyboardShouldPersistTaps="handled"
                    initialNumToRender={20}
                    windowSize={11}
                  />
                )}
                {onLoadEarlier && (atOldest || loadingEarlier) && !loading ? (
                  <View style={[styles.loadEarlier, away && styles.aboveJump]} pointerEvents="box-none">
                    <LoadEarlier earlier={earlier} loading={loadingEarlier} onLoad={onLoadEarlier} />
                  </View>
                ) : null}
                {away ? (
                  <Pressable onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })} style={styles.jump} accessibilityRole="button">
                    <Ionicons name="arrow-down" size={16} color={colors.text} />
                    <Text style={styles.jumpText}>Jump to latest</Text>
                  </Pressable>
                ) : null}
                <PromptArrows list={list} rows={rows} shown={shownRows} now={now} earlier={earlier} loadingEarlier={loadingEarlier} onLoadEarlier={onLoadEarlier} />
                <ImageViewer />
                <Sheet
                  visible={menu !== null}
                  onClose={() => setMenu(null)}
                  options={[
                    {
                      label: 'Copy text',
                      onPress: () => {
                        if (menu) Clipboard.setStringAsync(menu).catch(() => {});
                      },
                    },
                    {
                      label: 'Select text',
                      onPress: () => {
                        const text = menu;
                        setTimeout(() => setSelecting(text), AFTER_SHEET_MS);
                      },
                    },
                    ...(menu === null ? [] : askOptions(menu)),
                  ]}
                />
                <Sheet visible={selecting !== null} title="Select text" onClose={() => setSelecting(null)}>
                  <ScrollView style={styles.selectBox}>
                    <Text style={styles.selectText} selectable>
                      {selecting}
                    </Text>
                  </ScrollView>
                </Sheet>
              </View>
            </SessionKeysContext.Provider>
          </OpenTerminalContext.Provider>
        </ChatFindContext.Provider>
      </ChatSessionContext.Provider>
    </OpenFileProvider>
  );
}

const styles = StyleSheet.create({
  earlier: { color: colors.textFaint, fontSize: 12, textAlign: 'center', paddingVertical: spacing.md },
  container: { flex: 1, backgroundColor: colors.background },
  list: { paddingVertical: spacing.md },
  column: { alignSelf: 'center' },
  // A row with a match of the find, and the current match's row.
  hit: { position: 'absolute', left: -10, top: 6, bottom: 6, width: 3, borderRadius: 2, backgroundColor: 'rgba(234,165,73,0.35)' },
  hitActive: { backgroundColor: '#eaa549' },
  messageRow: { paddingVertical: 6 },
  groupRow: { paddingVertical: spacing.xs },
  timeRow: { paddingTop: spacing.md, paddingBottom: spacing.xs },
  error: { color: colors.attention, fontSize: 13, padding: spacing.md },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  loadingText: { color: colors.textDim, fontSize: 15 },
  // No transform: an inverted list already turns its empty component back the right
  // way (scaleY on iOS, both axes on Android). One of our own replaced it, and on
  // Android the text came out mirrored.
  empty: { color: colors.textFaint, textAlign: 'center', padding: spacing.xl },
  loadEarlier: { position: 'absolute', left: 0, right: 0, bottom: spacing.md, alignItems: 'center', zIndex: 1 },
  aboveJump: { bottom: spacing.md + JUMP_HEIGHT + spacing.sm },
  jump: {
    position: 'absolute',
    right: PADDING,
    bottom: spacing.md,
    height: JUMP_HEIGHT,
    borderRadius: JUMP_HEIGHT / 2,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  jumpText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  selectBox: { maxHeight: 420, paddingHorizontal: spacing.xl, paddingBottom: spacing.md },
  selectText: { color: colors.text, fontSize: 15, lineHeight: 22 },
});

/** Markdown at reading sizes, for the file viewer. */
export const markdownStyles = StyleSheet.create({
  body: { color: colors.text, fontSize: 15, lineHeight: 22 },
  // The body's line height would clip larger headings.
  heading1: { fontSize: 20, lineHeight: 30, fontWeight: '700', marginTop: 8, marginBottom: 4 },
  heading2: { fontSize: 20, lineHeight: 26, fontWeight: '700', marginTop: 8, marginBottom: 4 },
  heading3: { fontSize: 17, lineHeight: 24, fontWeight: '600', marginTop: 6, marginBottom: 2 },
  code_inline: { fontFamily: mono, backgroundColor: colors.surface, color: colors.text, borderRadius: 4 },
  fence: { fontFamily: mono, fontSize: 12, backgroundColor: colors.surface, color: colors.text, borderColor: colors.border, borderRadius: 6 },
  code_block: { fontFamily: mono, fontSize: 12, backgroundColor: colors.surface, color: colors.text, borderColor: colors.border, borderRadius: 6 },
  link: { color: colors.accent },
  blockquote: { backgroundColor: colors.surface, borderLeftColor: colors.border },
  hr: { backgroundColor: colors.border },
  table: { borderColor: colors.border },
  tr: { borderColor: colors.border },
});
