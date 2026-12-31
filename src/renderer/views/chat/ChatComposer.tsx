// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat's bottom block: what the session is doing, then a field that grows,
// and Send. Send types the text into the session and presses Enter; Shift+Enter
// is a new line. While the session works and nothing is written Send is Stop
// (Escape). Disabled when the session is not running. Files can go with the
// message (useChatAttachments.ts). The field is ComposerField.tsx. Nothing is
// sent while the CLI shows a menu in place of its prompt: Enter would answer it.
import { useState, useSyncExternalStore } from 'react';
import { openSessions } from '../../app/shell/state';
import { DictateButton } from '../listening/DictateButton';
import { hidesPrompt } from '../prompt-improver/hides-prompt';
import { AttachButton, AttachmentStrip } from './ChatAttachments';
import { ComposerField } from './ComposerField';
import { ComposerTools } from './ComposerTools';
import { getChatDraft, setChatDraft, subscribeChatDrafts } from './chat-drafts';
import { useAgentMentions } from './useCommandSuggestions';
import { withAgentRequests } from '../../../../shared/src/command-catalog-model';
import { sendEscape, sendLine } from './send-line';
import { sessionRuntime } from './session-source';
import type { ChatActivity } from './session-source';
import { StateStrip } from './StateStrip';
import { useChatAttachments } from './useChatAttachments';

function SendButton({ stop, disabled, onStop, onSend }: Readonly<{ stop: boolean; disabled: boolean; onStop: () => void; onSend: () => void }>) {
  return stop ? (
    <button type="button" className="chat-send chat-stop" aria-label="Stop" title="Interrupt (Esc)" onClick={onStop}>
      Stop
    </button>
  ) : (
    <button type="button" className="chat-send" aria-label="Send" disabled={disabled} onClick={onSend}>
      Send
    </button>
  );
}

function HeldNotice({ cli, onOpenTerminal }: Readonly<{ cli: string; onOpenTerminal: () => void }>) {
  return (
    <div className="chat-held" role="alert">
      Not sent: {cli} is asking something in the terminal. Answer it there first.{' '}
      <button type="button" className="chat-link" onClick={onOpenTerminal}>
        Open terminal
      </button>
    </div>
  );
}

/** Send: the text, and the paths of what is attached after it. It waits while one is still being saved. */
function useSubmit(sessionId: string, text: string, running: boolean, files: ReturnType<typeof useChatAttachments>) {
  const empty = !text.trim() && !files.items.length;
  const canSend = running && !empty && !files.saving;
  // The message a menu in the terminal held back: said until it changes.
  const message = `${sessionId}\n${text}`;
  const [held, setHeld] = useState('');
  if (held && held !== message) setHeld('');
  const agents = useAgentMentions(sessionId, text.includes('@'));
  const submit = () => {
    if (!canSend) return;
    if (hidesPrompt(openSessions.get(sessionId), sessionRuntime(sessionId))) {
      setHeld(message);
      return;
    }
    setHeld('');
    // A message that names an agent with @ also asks the CLI to call it.
    const line = withAgentRequests(
      text.trimEnd(),
      agents.map(({ slug }) => slug),
    );
    setChatDraft(sessionId, '');
    if (files.on) files.clear();
    void sendLine(sessionId, line, ...files.paths);
  };
  return { empty, canSend, submit, held: held === message };
}

export function ChatComposer({
  sessionId,
  cli,
  running,
  activity,
  working,
  onOpenTerminal,
}: Readonly<{
  sessionId: string;
  /** The CLI's name: "Claude", "Codex" or "OpenCode". */
  cli: string;
  running: boolean;
  activity: ChatActivity;
  working?: string | undefined;
  onOpenTerminal: () => void;
}>) {
  // The draft stays with the session until it is sent, whatever the view does meanwhile (chat-drafts.ts).
  const text = useSyncExternalStore(subscribeChatDrafts, () => getChatDraft(sessionId));
  const files = useChatAttachments(sessionId, running);
  const { canSend, empty, submit, held } = useSubmit(sessionId, text, running, files);
  const stop = running && activity === 'busy' && empty;
  const interrupt = () => sendEscape(sessionId);

  return (
    <div className="chat-composer" {...files.drop.handlers}>
      <StateStrip sessionId={sessionId} activity={running ? activity : 'idle'} cli={cli} working={working} stopShown={stop} onStop={interrupt} onOpenTerminal={onOpenTerminal} />
      <AttachmentStrip items={files.items} error={files.error} onRemove={files.remove} />
      {held ? <HeldNotice cli={cli} onOpenTerminal={onOpenTerminal} /> : null}
      <div className="chat-composer-row">
        {files.on ? <AttachButton disabled={!running} onFiles={files.addFiles} /> : null}
        <ComposerTools disabled={!running} />
        <ComposerField sessionId={sessionId} cli={cli} running={running} text={text} onSubmit={submit} onPaste={files.onPaste} />
        {running ? <DictateButton sessionId={sessionId} /> : null}
        <SendButton stop={stop} disabled={!canSend} onStop={interrupt} onSend={submit} />
      </div>
      {files.drop.dragging ? <div className="chat-drop-hint">Drop to attach</div> : null}
    </div>
  );
}
