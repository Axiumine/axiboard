// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the message box does, as the desktop's Chat composer: its draft and its files, what completes it, what was sent
// before, and Send, which types into the session only when nothing there would take it for an answer, and asks first
// when its prompt holds text that was not sent.
import { withAgentRequests, type MentionAgent } from '@axiboard/shared/agent-mentions';
import { useState } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { chatDraft, useDraft, useDrafts } from '../../ui/drafts';
import { useKeys, useShell } from '../../ui/hooks';
import { sendMessage } from '../../ui/prompt-waiting';
import { messageLine, typeInto, type Into } from '../../ui/session-input';
import { useBusy } from '../attempt';
import { pickFile, useAttachments, type Attachments } from './chat-files';
import { useImprove } from './chat-improve';
import { useSuggestions, type Suggestion } from './chat-suggestions';

export interface Composing {
  readonly sessionId: string;
  /** Read when it is typed into: the session may have another id by then. */
  readonly into: Into;
  readonly session: { readonly type?: string | null; readonly runtime?: string | null };
  /** The session's folder first, then its project's. */
  readonly folders: readonly string[];
  /** What was sent before, the oldest first. */
  readonly sent: readonly string[];
  /** The CLI works: it can be stopped. */
  readonly working: boolean;
  readonly suggesting: boolean;
  /** Settings has Attachments on. */
  readonly attaching: boolean;
  /** The view has the keyboard. */
  readonly focused: boolean;
  /** The box has it. */
  readonly writing: boolean;
  readonly stopWriting: () => void;
}

export interface Composer {
  readonly text: string;
  /** The text as it is now, which may be ahead of what was last drawn. */
  readonly read: () => string;
  readonly write: (text: string) => void;
  readonly files: Attachments;
  readonly suggestions: readonly Suggestion[];
  readonly active: number;
  readonly pick: (suggestion: Suggestion) => void;
  /** What Improve says, or that a pasted picture is being saved. */
  readonly said: string | null;
  readonly attach: () => Promise<void>;
  /** Escape in the session: stops what the agent does. */
  readonly stop: () => Promise<unknown>;
}

const ESC = '\u001b';

/** Which completion is active, and whether Escape put the list away; any change of the text starts over. */
function useChoice(items: readonly Suggestion[], text: string) {
  const [held, setHeld] = useState({ text: '', index: 0, gone: false });
  const now = held.text === text ? held : { text, index: 0, gone: false };
  const shown = now.gone ? [] : items;
  const active = now.index < shown.length ? now.index : 0;
  return {
    shown,
    active,
    move: (by: number) => setHeld({ ...now, index: (active + by + shown.length) % shown.length }),
    dismiss: () => setHeld({ ...now, gone: true }),
  };
}

/** Up in an empty box brings back what was sent, the latest first; Down goes the other way. */
function useHistory(sent: readonly string[], text: string, write: (text: string) => void): KeyBinding[] {
  const [at, setAt] = useState(-1);
  const browsing = sent[at] === text;
  const show = (index: number): void => {
    write(sent[index] ?? '');
    setAt(index);
  };
  const keys: KeyBinding[] = [];
  if (sent.length && (text === '' || browsing)) keys.push({ key: 'up', label: 'sent before', run: () => show(browsing ? Math.max(0, at - 1) : sent.length - 1) });
  if (browsing) keys.push({ key: 'down', run: () => show(at + 1) });
  return keys;
}

type Choice = ReturnType<typeof useChoice>;

/** While the list of completions shows, the arrows, Tab, Enter and Escape are its own. */
function choiceKeys(choice: Choice, pick: (suggestion: Suggestion) => void): KeyBinding[] {
  const active = choice.shown[choice.active];
  if (!active) return [];
  return [
    { key: 'return', label: 'complete', run: () => pick(active) },
    { key: 'tab', run: () => pick(active) },
    { key: 'up', label: 'choose', run: () => choice.move(-1) },
    { key: 'down', run: () => choice.move(1) },
    { key: 'escape', label: 'close list', run: choice.dismiss },
  ];
}

/** Asks which of the attached files to take off. */
function useDrop(files: Attachments): () => Promise<void> {
  const { dialogs } = useShell();
  return async () => {
    const picked = await dialogs.pick({ title: 'Remove an attachment', choices: files.paths.map((path) => ({ id: path, title: path })) });
    if (picked !== null) files.remove(picked);
  };
}

interface Message {
  readonly read: () => string;
  readonly write: (text: string) => void;
  readonly files: Attachments;
  readonly agents: readonly MentionAgent[];
}

/**
 * Sends what the box holds with its files, and drops what was sent once it is typed: what was written meanwhile stays.
 * The box stays open, as the desktop's does: what is typed next is text, never a key of the chat, and Escape leaves.
 */
function useSend({ into }: Composing, { read, write, files, agents }: Message): () => Promise<void> {
  const { link, dialogs } = useShell();
  const { run } = useBusy();
  return () =>
    run(async () => {
      // Keys that came in one piece, as on a slow line, reach the draft only after the one that sends.
      await Promise.resolve();
      const written = read();
      const { paths } = files;
      // A picture still being saved goes with this message, not with the next one.
      if (files.saving || (!written.trim() && !paths.length)) return;
      // A message that names an agent with @ also asks the CLI to call it.
      const line = messageLine(withAgentRequests(written.trimEnd(), agents), paths);
      if (!(await sendMessage({ link, dialogs }, into, line))) return;
      const now = read();
      if (now.startsWith(written)) write(now.slice(written.length));
      for (const path of paths) files.remove(path);
    });
}

export function useComposer(composing: Composing): Composer {
  const { sessionId, into, session, folders, sent, working, focused, writing } = composing;
  const { link, dialogs } = useShell();
  const [text, write] = useDraft(chatDraft(sessionId));
  const drafts = useDrafts();
  const read = (): string => drafts.read(chatDraft(sessionId));
  const attached = useAttachments({ link, dialogs, sessionId });
  // With Attachments off, nothing goes with the message but its text.
  const files: Attachments = composing.attaching ? attached : { ...attached, paths: [] };
  const { items, agents } = useSuggestions({ sessionId, runtime: session.runtime ?? null, folders, text, on: writing && composing.suggesting });
  const choice = useChoice(items, text);
  const history = useHistory(sent, text, write);
  const improver = useImprove({ sessionId, session, text, write, writing });
  const drop = useDrop(files);
  const send = useSend(composing, { read, write, files, agents });
  const attach = async (): Promise<void> => {
    const path = await pickFile({ link, dialogs }, folders);
    if (path !== null) files.add([path]);
  };
  const stop = (): Promise<unknown> => typeInto({ link, dialogs }, into, (type) => type(ESC));
  const pick = (suggestion: Suggestion): void => write(suggestion.apply(text));
  const own: KeyBinding[] = [
    { key: 'return', label: 'send', run: () => void send() },
    { key: 'ctrl+s', run: () => void send() },
    { key: 'escape', label: 'leave', run: composing.stopWriting },
    ...(composing.attaching ? [{ key: 'ctrl+o', label: 'attach', run: () => void attach() }] : []),
    ...(files.paths.length ? [{ key: 'ctrl+g', label: 'remove file', run: () => void drop() }] : []),
    ...(working ? [{ key: 'ctrl+x', label: 'stop', run: () => void stop() }] : []),
  ];
  // The first binding of a key is the one that runs: the list's, then Improve's, before the box's own.
  useKeys(focused && writing, [...choiceKeys(choice, pick), ...improver.keys, ...history, ...own]);
  const said = files.saving ? 'Saving the picture…' : improver.said;
  return { text, read, write, files, suggestions: choice.shown, active: choice.active, pick, said, attach, stop };
}
