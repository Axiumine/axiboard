// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conversation, oldest at the top and newest at the bottom: messages, tool
// calls folded into groups, the time after a pause. It stays on the newest
// message while it is in view; scrolled up, a chip leads back. `earlier`
// messages come before the oldest one here: a button at the top loads some.
// Cmd/Ctrl+F finds in it, folded blocks included (chat-find.ts).
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { groupTools, withSeparators } from '../../../../shared/src/chat/chat-groups';
import type { ChatRow } from '../../../../shared/src/chat/chat-groups';
import { planOf } from '../../../../shared/src/chat/file-refs';
import { genUiOf } from '../../../../shared/src/chat/genui';
import { questionsOf } from '../../../../shared/src/chat/questions';
import type { ChatImage, ChatItem } from '../../../../shared/src/chat/transcript';
import { useKeyBinding } from '../../app/keymap/react';
import { createFindController } from '../../ui/find/find-controller';
import { FindWidget } from '../../ui/find/FindWidget';
import { createChatFindEngine, foldSegments } from './chat-find';
import { ChatFindContext } from './fold';
import { GenUiCard } from './GenUiCard';
import { ImageViewer, ImageViewerContext } from './ImageTiles';
import { LoadEarlier } from './LoadEarlier';
import { AssistantMessage, CommandChip, CompactSummary, NoticeLine, TimeSeparator, UserBubble } from './MessageRows';
import { PlanCard } from './PlanCard';
import { QuestionCard, QuestionCardsContext } from './QuestionCard';
import { ThinkingRow, ToolGroup, ToolRow } from './ToolRows';
import { nodeOf } from '../../ui/event-target';

// Within this of the bottom the view follows new messages; further than AWAY it offers the way back.
const STICK = 80;
const AWAY = 400;

type RowProps = {
  row: ChatRow;
  sessionId: string | null;
  /** The session works / works or waits (only passed to the running row, so the others stay put). */
  busy: boolean;
  active: boolean;
};

function sameRow(a: RowProps, b: RowProps) {
  if (a.sessionId !== b.sessionId || a.busy !== b.busy || a.active !== b.active) return false;
  const x = a.row;
  const y = b.row;
  if (x.kind === 'time') return y.kind === 'time' && x.label === y.label;
  if (x.kind === 'item') return y.kind === 'item' && x.item === y.item && x.running === y.running && x.open === y.open;
  return y.kind === 'tools' && x.running === y.running && x.summary === y.summary
    && x.items.length === y.items.length && x.items.every((item, i) => item === y.items[i]);
}

const Row = memo(function Row({ row, sessionId, busy, active }: RowProps) {
  const cards = useContext(QuestionCardsContext);
  if (row.kind === 'time') return <TimeSeparator label={row.label} />;
  if (row.kind === 'tools') {
    return <ToolGroup id={row.id} items={row.items} summary={row.summary} running={row.running} active={active} busy={busy} sessionId={sessionId} />;
  }
  const item = row.item;
  switch (item.kind) {
    case 'user': return <UserBubble item={item} />;
    case 'assistant': return <AssistantMessage item={item} sessionId={sessionId} />;
    case 'command': return <CommandChip item={item} />;
    case 'compact': return <CompactSummary item={item} sessionId={sessionId} />;
    case 'notice': return <NoticeLine item={item} sessionId={sessionId} />;
    case 'thinking': return <ThinkingRow id={item.id} text={item.text} />;
    case 'tool': {
      const ui = genUiOf(item);
      if (ui) return <GenUiCard ui={ui} sessionId={sessionId} />;
      const plan = planOf(item);
      if (plan) return <PlanCard tool={item} plan={plan} waiting={!!row.running && active} sessionId={sessionId} />;
      const questions = cards && questionsOf(item);
      if (cards && questions) return <QuestionCard tool={item} questions={questions} waiting={!!row.open && cards.running} onOpenTerminal={cards.openTerminal} />;
      return <ToolRow tool={item} running={row.running && busy} sessionId={sessionId} />;
    }
  }
}, sameRow);

const isMacPlatform = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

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

export function ChatView({ items, error, busy, active, loading = false, sessionId, earlier = 0, loadingEarlier = false, onLoadEarlier }: {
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
  onLoadEarlier?: (count: number) => void;
}) {
  const { rows, folds } = useRows(items);

  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const awayRef = useRef(false);
  // Where the view was when earlier messages were asked for: they come in above it.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const [viewer, setViewer] = useState<{ images: ChatImage[]; index: number } | null>(null);

  // Find: the blocks it opened, the text of the folded ones, the bar's state.
  const view = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<ReadonlyMap<string, number>>(() => new Map());
  const foldsRef = useRef(folds);
  foldsRef.current = folds;
  const focusBack = useRef<HTMLElement | null>(null);
  const [find] = useState(() => {
    const engine = createChatFindEngine({
      column: () => content.current,
      scroller: () => scroller.current,
      folds: () => foldsRef.current,
      open: (ids) => setOpened((prev) => {
        const next = new Map(prev);
        for (const id of ids) next.set(id, (next.get(id) || 0) + 1);
        return next;
      }),
      focus: () => {
        const back = focusBack.current;
        if (back && back.isConnected) back.focus({ preventScroll: true });
      },
    });
    return { engine, controller: createFindController(engine, { delay: 100 }) };
  });
  // Leaving the conversation takes its marks away (the highlight registry is the page's).
  useEffect(() => () => find.controller.close({ focus: false }), [find]);
  // The rows' element is new once the conversation has loaded: search it.
  useEffect(() => { find.engine.contentChanged(); }, [find, loading]);
  useKeyBinding({
    id: 'chat-find',
    target: 'document',
    phase: 'capture',
    windows: 'this',
    handler: (event) => {
      const mod = isMacPlatform() ? event.metaKey : event.ctrlKey;
      if (!mod || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return false;
      const root = view.current;
      if (!root || !root.getClientRects().length) return false;
      const panel = root.closest('.chat-panel') || root;
      const target = nodeOf(event.target);
      if (target && target !== document.body && target !== document.documentElement && !panel.contains(target)) return false;
      event.preventDefault();
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && panel.contains(focused) && !focused.closest('.chat-find-bar')) focusBack.current = focused;
      find.controller.open();
      return true;
    },
  });

  const toBottom = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stick.current = distance < STICK;
    const next = distance > AWAY;
    if (next !== awayRef.current) { awayRef.current = next; setAway(next); }
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (anchor.current) {
      el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height);
      anchor.current = null;
    } else if (stick.current) {
      toBottom();
    }
  }, [rows, loading, toBottom]);
  useEffect(() => { if (!loadingEarlier) anchor.current = null; }, [loadingEarlier]);

  // Images loading and rows opening change the height: stay on the newest message meanwhile.
  useEffect(() => {
    const el = content.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => { if (stick.current && !anchor.current) toBottom(); });
    observer.observe(el);
    return () => observer.disconnect();
  }, [toBottom, loading]);

  const loadEarlier = useCallback((count: number) => {
    const el = scroller.current;
    if (el) anchor.current = { height: el.scrollHeight, top: el.scrollTop };
    onLoadEarlier?.(count);
  }, [onLoadEarlier]);

  const jump = () => {
    stick.current = true;
    const el = scroller.current;
    if (el) el.scrollTo?.({ top: el.scrollHeight, behavior: 'smooth' });
    else toBottom();
  };
  const openImages = useCallback((images: ChatImage[], index: number) => setViewer({ images, index }), []);

  return (
    <ImageViewerContext.Provider value={openImages}>
      <ChatFindContext.Provider value={opened}>
        <div className="chat-view" ref={view}>
          <FindWidget controller={find.controller} className="chat-find-bar" label="Find in conversation" />
          {error ? <div className="chat-error-line" role="alert">{error}</div> : null}
          {loading && !rows.length ? (
            <div className="chat-loading" aria-live="polite">
              <span className="chat-spinner" aria-hidden />
              <span>Loading the conversation…</span>
            </div>
          ) : (
            <div className="chat-scroll" ref={scroller} onScroll={onScroll}>
              <div className="chat-column" ref={content}>
                {onLoadEarlier && !loading ? <LoadEarlier earlier={earlier} loading={loadingEarlier} onLoad={loadEarlier} /> : null}
                {!rows.length && !earlier ? <div className="chat-empty">No messages yet.</div> : null}
                {rows.map((row) => (
                  <Row
                    key={row.id}
                    row={row}
                    sessionId={sessionId}
                    busy={row.kind !== 'time' && row.running ? busy : false}
                    active={row.kind !== 'time' && row.running ? active : false}
                  />
                ))}
              </div>
            </div>
          )}
          {away ? <button type="button" className="chat-jump" onClick={jump}>↓ Jump to latest</button> : null}
          {viewer ? (
            <ImageViewer images={viewer.images} index={viewer.index} onIndex={(index) => setViewer({ ...viewer, index })} onClose={() => setViewer(null)} />
          ) : null}
        </div>
      </ChatFindContext.Provider>
    </ImageViewerContext.Provider>
  );
}
