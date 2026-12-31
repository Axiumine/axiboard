// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat of a session: its conversation and a composer to write in it
// (chat-host.tsx mounts it in #chat-view). A port of the phone's chat.
import { useEffect, useState } from 'react';
import { ContextMeter } from '../../ui/ContextMeter';
import { QuietMark } from '../../ui/QuietMark';
import { showChatSelectionMenu } from '../agent-profiles/ask-chat-menu';
import { ChatComposer } from './ChatComposer';
import { CodeColours } from './ChatMarkdown';
import { LastReplyContext } from './MessageRows';
import { ChatView } from './ChatView';
import { QuestionCardsContext, useQuestionCards } from './QuestionCard';
import { SessionKeysContext, useSessionKeys } from './session-keys';
import { elapsedLabel } from './StateStrip';
import { useChatSession } from './session-source';
import { lastUserTime, useChatTranscript } from './useChatTranscript';

/** How long the session has worked, from the user's last message, ticking each second while it works. */
function useWorking(since: number | undefined, busy: boolean): string | undefined {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return undefined;
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);
  return busy && since !== undefined ? elapsedLabel(Date.now() - since) : undefined;
}

export function ChatPanel({ sessionId, onOpenTerminal }: Readonly<{ sessionId: string | null; onOpenTerminal: () => void }>) {
  const session = useChatSession(sessionId);
  const transcript = useChatTranscript(sessionId && !session.isShell ? sessionId : null);
  const busy = session.activity === 'busy';
  const working = useWorking(lastUserTime(transcript.items), busy);
  const questionCards = useQuestionCards(session.running, onOpenTerminal);
  const typeAnswer = useSessionKeys(sessionId, session);
  const lastReply = busy ? null : (transcript.items.findLast((item) => item.kind === 'assistant' && item.text)?.id ?? null);

  if (!sessionId) {
    return (
      <div className="chat-panel" data-session-id="">
        <div className="chat-empty">No session selected</div>
      </div>
    );
  }
  if (session.isShell) {
    return (
      <div className="chat-panel" data-session-id={sessionId}>
        <div className="chat-empty">
          A shell has no conversation.{' '}
          <button type="button" className="chat-link" onClick={onOpenTerminal}>
            Open terminal
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="chat-panel" data-session-id={sessionId} onContextMenu={(event) => showChatSelectionMenu(event, sessionId)}>
      <ContextMeter sessionId={sessionId} className="chat-context" sentence />
      <QuietMark sessionId={sessionId} className="chat-context" sentence />
      <QuestionCardsContext.Provider value={questionCards}>
        <SessionKeysContext.Provider value={typeAnswer}>
          <CodeColours>
            <LastReplyContext.Provider value={lastReply}>
              <ChatView key={sessionId} items={transcript.items} error={transcript.error} busy={busy} active={busy || session.activity === 'attention'} loading={transcript.loading} sessionId={sessionId} earlier={transcript.earlier} loadingEarlier={transcript.loadingEarlier} onLoadEarlier={transcript.loadEarlier} />
            </LastReplyContext.Provider>
          </CodeColours>
        </SessionKeysContext.Provider>
      </QuestionCardsContext.Provider>
      <ChatComposer sessionId={sessionId} cli={session.cli} running={session.running} activity={session.activity} working={working} onOpenTerminal={onOpenTerminal} />
    </div>
  );
}
