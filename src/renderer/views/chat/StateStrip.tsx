// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Above the composer: while the session works, for how long and how to stop it;
// while it waits for an answer, a way to the terminal, where choice prompts are
// answered. A permission Claude asks is answered here too (PermissionAsk.tsx).
import type { WaitingItem } from '../../../../shared/src/overview/sources-sessions';
import { lookAtWaits, useSessionWait } from '../needs/session-waits';
import { PermissionAsk } from './PermissionAsk';
import type { ChatActivity } from './session-source';

/** How long something has run: "44s", "3m 5s", "1h 5m". */
export function elapsedLabel(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** It waits for an answer: a permission of Claude's is answered here, the rest in the terminal. */
function Waiting({ sessionId, cli, wait, onOpenTerminal }: Readonly<{ sessionId: string; cli: string; wait: WaitingItem | undefined; onOpenTerminal: () => void }>) {
  // Only Claude Code tells what it asks for: Codex and OpenCode are answered in the terminal.
  const call = cli === 'Claude' && wait?.kind === 'permission' ? wait.call : undefined;
  if (call) return <PermissionAsk key={call.callId} sessionId={sessionId} call={call} look={lookAtWaits} onOpenTerminal={onOpenTerminal} />;
  return (
    <div className="chat-strip chat-strip-waiting" role="status">
      <span className="chat-strip-text">{cli} is waiting for your answer</span>
      <button type="button" className="chat-btn chat-btn-primary" onClick={onOpenTerminal}>
        Open terminal
      </button>
    </div>
  );
}

export function StateStrip({
  sessionId,
  activity,
  cli,
  working,
  stopShown,
  onStop,
  onOpenTerminal,
}: Readonly<{
  sessionId: string;
  activity: ChatActivity;
  /** The CLI's name: "Claude", "Codex" or "OpenCode". */
  cli: string;
  /** How long it has worked, when known. */
  working?: string | undefined;
  /** The Send button is Stop now: no second button. */
  stopShown: boolean;
  onStop: () => void;
  onOpenTerminal: () => void;
}>) {
  // The request stays after the session was looked at, when its mark is gone. Axiboard's own questions have their dialog.
  const wait = useSessionWait(sessionId);
  if (activity === 'attention' || (wait && wait.kind !== 'confirmation')) return <Waiting sessionId={sessionId} cli={cli} wait={wait} onOpenTerminal={onOpenTerminal} />;
  if (activity !== 'busy') return null;
  return (
    <div className="chat-strip" role="status" aria-live="polite">
      <span className="chat-dot" aria-hidden />
      <span className="chat-strip-text">
        {cli} is working{working ? ` · ${working}` : ''}
      </span>
      {stopShown ? null : (
        <button type="button" className="chat-btn" onClick={onStop}>
          Stop
        </button>
      )}
    </div>
  );
}
