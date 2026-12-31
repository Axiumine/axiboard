// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conversation, oldest at the top and newest at the bottom: messages, tool
// calls folded into groups, the time after a pause. It stays on the newest
// message while it is in view; scrolled up, a chip leads back. `earlier`
// messages come before the oldest one here: a button at the top loads some.
// Cmd/Ctrl+F finds in it, folded blocks included (chat-find.ts).
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ContextType, ReactElement, RefObject } from 'react';
import { groupTools, withSeparators } from '../../../../shared/src/chat/chat-groups';
import type { ChatRow, ToolItem } from '../../../../shared/src/chat/chat-groups';
import { planOf } from '../../../../shared/src/chat/file-refs';
import { genUiOf } from '../../../../shared/src/chat/genui';
import { questionsOf } from '../../../../shared/src/chat/questions';
import type { ChatImage, ChatItem } from '../../../../shared/src/chat/transcript';
import { FindWidget } from '../../ui/find/FindWidget';
import { foldSegments } from './chat-find';
import { ChatFindContext } from './fold';
import { GenUiCard } from './GenUiCard';
import { ImageViewer, ImageViewerContext } from './ImageTiles';
import { LoadEarlier } from './LoadEarlier';
import { AssistantMessage, CommandChip, CompactSummary, NoticeLine, TimeSeparator, UserBubble } from './MessageRows';
import { PlanCard } from './PlanCard';
import { PromptNav } from './PromptNav';
import { QuestionCard, QuestionCardsContext } from './QuestionCard';
import { SessionKeysContext } from './session-keys';
import { ThinkingRow, ToolGroup, ToolRow } from './ToolRows';
import { useChatFind } from './useChatFind';
import { useChatScroll } from './useChatScroll';

type RowProps = {
  row: ChatRow;
  sessionId: string | null;
  /** The session works / works or waits (only passed to the running row, so the others stay put). */
  busy: boolean;
  active: boolean;
};

type Kind<K extends ChatRow['kind']> = Extract<ChatRow, { kind: K }>;

const sameItemRow = (x: Kind<'item'>, y: Kind<'item'>): boolean => x.item === y.item && x.running === y.running && x.open === y.open && x.next === y.next;

const sameToolsRow = (x: Kind<'tools'>, y: Kind<'tools'>): boolean => x.running === y.running && x.summary === y.summary && x.items.length === y.items.length && x.items.every((item, i) => item === y.items[i]);

/** Whether two rows show the same. */
function sameContent(x: ChatRow, y: ChatRow): boolean {
  if (x.kind === 'time') return y.kind === 'time' && x.label === y.label;
  if (x.kind === 'item') return y.kind === 'item' && sameItemRow(x, y);
  return y.kind === 'tools' && sameToolsRow(x, y);
}

function sameRow(a: RowProps, b: RowProps) {
  if (a.sessionId !== b.sessionId || a.busy !== b.busy || a.active !== b.active) return false;
  return sameContent(a.row, b.row);
}

/** A message, a command, a summary, a notice or a thinking line as its row. */
function messageElement(item: Exclude<ChatItem, ToolItem>, sessionId: string | null): ReactElement {
  switch (item.kind) {
    case 'user':
      return <UserBubble item={item} />;
    case 'assistant':
      return <AssistantMessage item={item} sessionId={sessionId} />;
    case 'command':
      return <CommandChip item={item} />;
    case 'compact':
      return <CompactSummary item={item} sessionId={sessionId} />;
    case 'notice':
      return <NoticeLine item={item} sessionId={sessionId} />;
    case 'thinking':
      return <ThinkingRow id={item.id} text={item.text} />;
  }
}

/** What a tool call's row is drawn with: its row, and what the session and the conversation say. */
type ToolRowView = Readonly<
  RowProps & {
    row: Kind<'item'>;
    cards: ContextType<typeof QuestionCardsContext>;
    /** A plan can be answered here: there are keys to type into the session. */
    answerable: boolean;
  }
>;

/** A plan waits while its call runs in a session that waits, or while it is open and can be answered. */
const planWaits = ({ row, active, answerable }: ToolRowView): boolean => (!!row.running && active) || (!!row.open && answerable);

/** A tool call as a row: its interface, its plan or its question as cards, else the call itself. */
function toolElement(tool: ToolItem, view: ToolRowView): ReactElement {
  const { row, sessionId, busy, cards } = view;
  const ui = genUiOf(tool);
  if (ui) return <GenUiCard ui={ui} sessionId={sessionId} />;
  const plan = planOf(tool);
  if (plan) return <PlanCard tool={tool} plan={plan} waiting={planWaits(view)} next={!!row.next} sessionId={sessionId} />;
  const questions = cards && questionsOf(tool);
  if (cards && questions) return <QuestionCard tool={tool} questions={questions} waiting={!!row.open && cards.running} next={!!row.next} onOpenTerminal={cards.openTerminal} />;
  return <ToolRow tool={tool} running={row.running && busy} sessionId={sessionId} />;
}

const Row = memo(function Row({ row, sessionId, busy, active }: RowProps) {
  const cards = useContext(QuestionCardsContext);
  const answerable = useContext(SessionKeysContext) !== null;
  if (row.kind === 'time') return <TimeSeparator label={row.label} />;
  if (row.kind === 'tools') {
    return <ToolGroup id={row.id} items={row.items} summary={row.summary} running={row.running} active={active} busy={busy} sessionId={sessionId} />;
  }
  const item = row.item;
  if (item.kind === 'tool') return toolElement(item, { row, sessionId, busy, active, cards, answerable });
  return messageElement(item, sessionId);
}, sameRow);

/** The current minute, so the times between messages stay right. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** The rows of the conversation and the text of their folded blocks, which the search reads. */
function useRows(items: ChatItem[]) {
  const now = useMinute();
  const cards = useContext(QuestionCardsContext) !== null;
  const rows = useMemo(() => withSeparators(groupTools(items, cards), now), [items, now, cards]);
  const folds = useMemo(() => foldSegments(rows, cards), [rows, cards]);
  return { rows, folds };
}

type ConversationProps = Readonly<{
  rows: ChatRow[];
  sessionId: string | null;
  busy: boolean;
  active: boolean;
  loading: boolean;
  earlier: number;
  loadingEarlier: boolean;
  /** Missing when there is no way to load earlier messages. */
  onLoadEarlier: ((count: number) => void) | undefined;
  scroller: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
}>;

/** The rows of the conversation, or the spinner while they are on their way. */
function Conversation({ rows, sessionId, busy, active, loading, earlier, loadingEarlier, onLoadEarlier, scroller, content, onScroll }: ConversationProps) {
  if (loading && !rows.length) {
    return (
      <div className="chat-loading" aria-live="polite">
        <span className="chat-spinner" aria-hidden />
        <span>Loading the conversation…</span>
      </div>
    );
  }
  return (
    <div className="chat-scroll" ref={scroller} onScroll={onScroll}>
      <div className="chat-column" ref={content}>
        {onLoadEarlier && !loading ? <LoadEarlier earlier={earlier} loading={loadingEarlier} onLoad={onLoadEarlier} /> : null}
        {!rows.length && !earlier ? <div className="chat-empty">No messages yet.</div> : null}
        {rows.map((row) => (
          <Row key={row.id} row={row} sessionId={sessionId} busy={row.kind !== 'time' && row.running ? busy : false} active={row.kind !== 'time' && row.running ? active : false} />
        ))}
      </div>
    </div>
  );
}

type ChatViewProps = Readonly<{
  items: ChatItem[];
  error: string;
  /** The session works. */
  busy: boolean;
  /** The session works or waits for an answer. */
  active: boolean;
  /** The transcript is on its way: a spinner, not "No messages". */
  loading?: boolean;
  sessionId: string | null;
  earlier?: number;
  loadingEarlier?: boolean;
  onLoadEarlier?: ((count: number) => void) | undefined;
}>;

export function ChatView({ items, error, busy, active, loading = false, sessionId, earlier = 0, loadingEarlier = false, onLoadEarlier }: ChatViewProps) {
  const { rows, folds } = useRows(items);

  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const scroll = useChatScroll({ scroller, content, rows, loading, loadingEarlier });
  const { away, onScroll, hold, jump } = scroll;
  const [viewer, setViewer] = useState<{ images: ChatImage[]; index: number } | null>(null);
  const { view, opened, controller } = useChatFind({ content, scroller, folds, loading, moves: scroll.moves });

  const loadEarlier = useCallback(
    (count: number) => {
      hold();
      onLoadEarlier?.(count);
    },
    [hold, onLoadEarlier],
  );

  const openImages = useCallback((images: ChatImage[], index: number) => setViewer({ images, index }), []);

  return (
    <ImageViewerContext.Provider value={openImages}>
      <ChatFindContext.Provider value={opened}>
        <div className="chat-view" ref={view}>
          <FindWidget controller={controller} className="chat-find-bar" label="Find in conversation" />
          {error ? (
            <div className="chat-error-line" role="alert">
              {error}
            </div>
          ) : null}
          {loading ? null : <PromptNav items={items} scroller={scroller} scroll={scroll} earlier={earlier} loadingEarlier={loadingEarlier} onLoadEarlier={onLoadEarlier && loadEarlier} />}
          <Conversation rows={rows} sessionId={sessionId} busy={busy} active={active} loading={loading} earlier={earlier} loadingEarlier={loadingEarlier} onLoadEarlier={onLoadEarlier && loadEarlier} scroller={scroller} content={content} onScroll={onScroll} />
          {away ? (
            <button type="button" className="chat-jump" onClick={jump}>
              ↓ Jump to latest
            </button>
          ) : null}
          {viewer ? <ImageViewer images={viewer.images} index={viewer.index} onIndex={(index) => setViewer({ ...viewer, index })} onClose={() => setViewer(null)} /> : null}
        </div>
      </ChatFindContext.Provider>
    </ImageViewerContext.Provider>
  );
}
