// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat of a session: its transcript as it is written, tool calls folded, and its questions answered from here.
import { groupTools, withSeparators, type ChatRow } from '@axiboard/shared/chat/chat-groups';
import { earlierChoices, earlierLabel } from '@axiboard/shared/earlier-messages';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { useRef, useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { chatDraft, useDraft } from '../../ui/drafts';
import { useKeys, useShell } from '../../ui/hooks';
import { MarkdownText, Message, Scroll, useTheme, colorOf } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { attempt, useNow } from '../attempt';
import { useSeen } from '../terminal/seen';
import { attachFile } from './attach';
import { answerQuestions, approvePlan, changePlan, writeMessage } from './chat-answers';
import { blocksOf, findBlocks, openPrompt, type Block } from './chat-model';
import { resume, type Deps } from './session-actions';
import { useTranscript } from './use-transcript';
import { sessionOf } from '../../ui/target';

/** How the view shows the conversation: details of the tools, and what is looked for in it. */
function useReadingChoices() {
  const { dialogs } = useShell();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const find = async (): Promise<void> => {
    const typed = await dialogs.prompt({ title: 'Find in the chat', initial: query });
    if (typed !== null) setQuery(typed.trim());
  };
  return { expanded, toggle: () => setExpanded(!expanded), query, find, endFind: () => setQuery('') };
}

type Choices = ReturnType<typeof useReadingChoices>;
type Reading = ReturnType<typeof useTranscript>;

/** Asks how many of the earlier messages, and reads them. */
function useEarlier(reading: Reading): (() => Promise<void>) | null {
  const { dialogs } = useShell();
  const { before } = reading;
  if (!reading.earlier || before === undefined) return null;
  return async () => {
    const choices = earlierChoices(reading.earlier).map((count) => ({ id: String(count), title: earlierLabel(count) }));
    const picked = await dialogs.pick({ title: 'Load earlier messages', choices });
    if (picked !== null) await attempt(dialogs, () => reading.loadEarlier(Number(picked), before));
  };
}

interface Session {
  readonly sessionId: string;
  readonly running: boolean;
}

/** The keys that write in the session: a message, and the answer to what its prompt shows. */
function useWriteKeys({ sessionId, running }: Session, rows: readonly ChatRow[]): KeyBinding[] {
  const { link, dialogs, navigation } = useShell();
  const [draft, , sent] = useDraft(chatDraft(sessionId));
  const current = useRef(sessionId);
  current.current = sessionId;
  const deps: Deps = { link, dialogs, navigation, reload: () => undefined };
  if (!running) return [{ key: 'r', label: 'resume', run: () => void resume(deps, { sessionId, projectPath: '' }) }];
  const keys: KeyBinding[] = [
    { key: 't', label: 'terminal', run: () => navigation.open('terminal.live', { sessionId }) },
    { key: 'i', label: draft ? 'go on writing' : 'write', run: () => void writeMessage(link, dialogs, current, sent) },
  ];
  if (link.has('save-session-attachment')) keys.push({ key: 'u', label: 'attach', run: () => void attachFile(link, dialogs, sessionId) });
  const open = openPrompt(rows);
  if (open?.kind === 'question') keys.push({ key: 'q', label: 'answer', run: () => void answerQuestions(link, dialogs, sessionId, open) });
  if (open?.kind === 'plan') {
    keys.push({ key: 'y', label: 'approve plan', run: () => void approvePlan(link, dialogs, sessionId) });
    keys.push({ key: 'c', label: 'change plan', run: () => void changePlan(link, dialogs, sessionId, open.id) });
  }
  return keys;
}

function readKeys(choices: Choices, earlier: (() => Promise<void>) | null): KeyBinding[] {
  const keys: KeyBinding[] = [
    { key: 'd', label: choices.expanded ? 'fold' : 'details', run: choices.toggle },
    { key: 'f', label: 'find', run: () => void choices.find() },
  ];
  if (choices.query) keys.push({ key: 'escape', label: 'end find', run: choices.endFind });
  if (earlier) keys.push({ key: 'p', label: 'earlier', run: () => void earlier() });
  return keys;
}

const FIRST_LINE = 80;
const MOST_QUOTABLE = 40;

/** "a": Ask an agent about one of the latest messages, or about a text written there. */
function useAskKey(sessionId: string, blocks: readonly Block[]): KeyBinding[] {
  const { link, dialogs, navigation } = useShell();
  if (!link.has('get-agents')) return [];
  const run = async (): Promise<void> => {
    const latest = blocks.filter((block) => block.text.trim()).slice(-MOST_QUOTABLE);
    const choices = latest.toReversed().map((block) => ({ id: block.key, title: block.text.trim().split('\n', 1).join('').slice(0, FIRST_LINE) }));
    const picked = await dialogs.pick({ title: 'Ask an agent about', choices: [{ id: '', title: 'A text you write, or the session alone' }, ...choices] });
    if (picked === null) return;
    const text = blocks.find((block) => block.key === picked)?.text ?? '';
    navigation.open('agents.ask', { focusOn: { from: sessionId, text } });
  };
  return [{ key: 'a', label: 'ask an agent', run: () => void run() }];
}

function Body({ block }: Readonly<{ block: Block }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingBottom={1}>
      {block.markdown ? <MarkdownText content={block.text} focused={false} inline /> : <text fg={colorOf(theme, block.tone)}>{block.text}</text>}
    </box>
  );
}

/**
 * The CLI can wait on a prompt that is not in the transcript: Claude Code writes a question there only once it is
 * answered, and a permission never. The chat cannot show it, so it says where it is.
 */
function Waiting({ sessionId, rows }: Readonly<{ sessionId: string; rows: readonly ChatRow[] }>): ReactNode {
  const { live, notices } = useLiveSessions();
  const state = live[sessionId];
  const waits = !!state && !state.exited && (state.attention || notices.attention.has(sessionId));
  return waits && !openPrompt(rows) ? <Message text="The session waits for your answer: press t to answer it in the terminal." tone="warning" /> : null;
}

function status(reading: Reading, shown: number, query: string): string | null {
  if (reading.loading) return 'Loading…';
  if (query) return `${shown} with "${query}"`;
  if (reading.earlier) return `${reading.earlier} earlier messages: p reads them`;
  return reading.items.length ? null : 'Nothing was said yet';
}

export function ChatView({ target, focused }: ViewProps): ReactNode {
  const sessionId = sessionOf(target);
  // Read here, it is not told of, as with its terminal on screen.
  useSeen(sessionId, sessionId !== '');
  const reading = useTranscript(sessionId);
  const store = useLiveSessions();
  const session = store.folders.flatMap((folder) => folder.sessions).find((one) => one.sessionId === sessionId);
  const running = !!store.live[sessionId] && !store.live[sessionId].exited;
  const choices = useReadingChoices();
  const now = useNow();
  const rows = withSeparators(groupTools([...reading.items]), now);
  const all = blocksOf(rows, choices.expanded);
  const blocks = choices.query ? findBlocks(all, choices.query) : all;
  const earlier = useEarlier(reading);
  useKeys(focused, [...useWriteKeys({ sessionId, running }, rows), ...readKeys(choices, earlier), ...useAskKey(sessionId, blocks)]);
  const note = status(reading, blocks.length, choices.query);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {session ? <Message text={`${sessionTitle(session)}${running ? '' : ' · not running'}`} tone="accent" /> : null}
      {reading.error ? <Message text={`Error: ${reading.error}`} tone="danger" /> : null}
      {note ? <Message text={note} /> : null}
      <Waiting sessionId={sessionId} rows={rows} />
      <Scroll focused={focused} follow>
        {blocks.map((block) => (
          <Body key={block.key} block={block} />
        ))}
      </Scroll>
    </box>
  );
}
