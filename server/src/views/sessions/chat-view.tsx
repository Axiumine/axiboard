// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat of a session, as the desktop's: its transcript as it is written, tool calls folded, its questions answered
// from here, and the message box under it.
import { groupTools, withSeparators } from '@axiboard/shared/chat/chat-groups';
import { isPrompt, promptsOf } from '@axiboard/shared/chat/prompts';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useCopy } from '../../ui/clipboard';
import { useShell } from '../../ui/hooks';
import { canBeRead } from '../../ui/guards';
import { Prepared, usePrepared } from '../../ui/prepared';
import { Scroll } from '../../ui/scroll';
import { Message } from '../../ui/state';
import { sessionOf } from '../../ui/target';
import { ThemeContext, plainCode, useTheme } from '../../ui/theme';
import { useNow } from '../attempt';
import { useSeen } from '../terminal/seen';
import { openBlockMenu, type BlockTools } from './chat-actions';
import { useComposer } from './chat-compose';
import { ComposerBox } from './chat-composer';
import { useJump, wantedCall } from './chat-jump';
import { useCommandsKey } from '../agent-setup/from-chat';
import { useChatKeys, useReadingChoices } from './chat-keys';
import { Body } from './chat-messages';
import { usePromptCommands } from './prompt-commands';
import { blocksOf, findBlocks, openPrompt } from './chat-model';
import { OverView, type Over } from './chat-over';
import { usePromptKeys, useSelection } from './chat-select';
import { useChatSession } from './chat-session';
import { StateStrip } from './chat-strip';
import { PermissionAsk, useAsked } from './permission-ask';
import { useTranscript } from './use-transcript';

type Reading = ReturnType<typeof useTranscript>;

function status(reading: Reading, shown: number, query: string): string | null {
  if (reading.loading) return 'Loading…';
  if (query) return `${shown} with "${query}"`;
  if (reading.earlier) return `${reading.earlier} earlier messages: p reads them`;
  return reading.items.length ? null : 'Nothing was said yet';
}

/** The code of what is said in its colours, or plain while "Syntax highlighting" is off. */
function CodeColours({ on, children }: Readonly<{ on: boolean; children: ReactNode }>): ReactNode {
  const theme = useTheme();
  return <ThemeContext.Provider value={on ? theme : plainCode(theme)}>{children}</ThemeContext.Provider>;
}

/** While the CLI asks something, what is written waits. */
function Held({ cli, writing, waits }: Readonly<{ cli: string; writing: boolean; waits: boolean }>): ReactNode {
  return writing && waits ? <Message text={`${cli} is asking: what you write is kept, and can be sent once that is answered. Leave the message (esc) to answer it.`} tone="warning" /> : null;
}

interface Asking {
  readonly sessionId: string;
  readonly focused: boolean;
}

/** Whether the message box is written; `typing` says it at once, to the keys that come before the box is drawn. */
function useWriting(writable: boolean) {
  const [wanted, setWanted] = useState(false);
  const writing = wanted && writable;
  const typing = useRef(false);
  typing.current = writing;
  const write = (): void => {
    typing.current = writable;
    setWanted(true);
  };
  return { writing, typing, write, stopWriting: () => setWanted(false) };
}

/** All the chat holds while it is on screen, whatever stands over it. */
/** Fewer rows than this show nothing of a plan. */
const LEAST_PLAN = 3;

function useChat({ sessionId, focused }: Asking) {
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  const reading = useTranscript(sessionId);
  const session = useChatSession(sessionId);
  const choices = useReadingChoices();
  const now = useNow();
  const rows = withSeparators(groupTools([...reading.items], session.questions), now);
  const all = blocksOf(rows, choices.expanded, choices.opened, session.questions);
  const blocks = choices.query ? findBlocks(all, choices.query) : all;
  const prompts = promptsOf([...reading.items]);
  const box = useRef<ScrollBoxRenderable>(null);
  const selection = useSelection(blocks, box);
  const { call, look } = useAsked(sessionId, session.waits);
  const [over, show] = useState<Over | null>(null);
  const front = focused && !over;
  const { writing, typing, write, stopWriting } = useWriting(session.writable);
  // The requests as they were written: their list has each on one line.
  const sent = reading.items.flatMap((item) => ((item.kind === 'user' || item.kind === 'command') && isPrompt(item) && item.text ? [item.text] : []));
  // Read when it is typed: the same object all along, which says what the session is by then.
  const into = useRef({ current: sessionId, cli: session.cli }).current;
  Object.assign(into, { current: sessionId, cli: session.cli });
  const composer = useComposer({ sessionId, into, session: session.kind, folders: session.folders, sent, working: session.busy, suggesting: session.suggestions, attaching: session.attachments, focused: front, writing, stopWriting });
  const tools: BlockTools = { link, dialogs, navigation, sessionId, copy, show, unfold: choices.unfold, opened: choices.opened };
  // The plan that waits for a yes: a permission asked meanwhile comes first.
  const plan = usePrepared(`${sessionId}\n${openPrompt(rows)?.id ?? ''}`, front && !writing && call === null, () => canBeRead(box.current, LEAST_PLAN));
  const approve = (give: () => void): void => {
    // The plan is the last thing said: in sight while Enter is waited for.
    box.current?.scrollTo(box.current.scrollHeight);
    plan.prepare('Approve the plan above?', give);
  };
  return { sessionId, reading, session, choices, now, rows, blocks, prompts, box, selection, call, look, over, show, writing, typing, write, composer, tools, plan, approve };
}

/** The keys while the conversation is read: not while the box is written, nor under what stands over it. */
function useReadKeys(chat: ReturnType<typeof useChat>, focused: boolean): void {
  const { session, composer, choices, blocks, selection, box } = chat;
  const reading = { earlier: chat.reading.earlier, before: chat.reading.before, loadEarlier: chat.reading.loadEarlier };
  const prompts = usePromptKeys({ prompts: chat.prompts, blocks, selection, reading, box });
  usePromptCommands(session.prompts ? prompts : []);
  useChatKeys(focused && !chat.over && !chat.writing, {
    sessionId: chat.sessionId,
    running: session.running,
    writable: session.writable,
    working: session.busy && !session.waits,
    attachments: session.attachments,
    rows: chat.rows,
    asked: chat.call !== null,
    draft: composer.text,
    write: chat.write,
    approve: chat.approve,
    attach: composer.attach,
    stop: composer.stop,
    choices,
    reading,
    blocks,
    selection,
    tools: chat.tools,
    prompts: session.prompts ? prompts : [],
  });
}

/** The call the chat was opened at, and "/" for the commands, which come back to the message box. */
function useArrivals(chat: ReturnType<typeof useChat>, target: ViewProps['target'], focused: boolean): void {
  useJump(wantedCall(target), chat);
  useCommandsKey({ sessionId: chat.sessionId, projectId: target.projectId }, focused && !chat.over && !chat.writing && chat.session.writable);
}

/** `below` is drawn under the chat, and goes with it while a picture, a diff or a plan stands over it. */
export function ChatView({ target, focused, below }: ViewProps & { readonly below: ReactNode }): ReactNode {
  const sessionId = sessionOf(target);
  // Read here, it is not told of, as with its terminal on screen.
  useSeen(sessionId, sessionId !== '');
  const chat = useChat({ sessionId, focused });
  useReadKeys(chat, focused);
  useArrivals(chat, target, focused);
  const { reading, session, blocks, selection, call, over, show, writing, composer, tools, box } = chat;
  if (over) {
    return (
      <CodeColours on={session.coloured || over.kind !== 'text'}>
        <OverView over={over} sessionId={sessionId} focused={focused} show={show} />
      </CodeColours>
    );
  }
  const note = status(reading, blocks.length, chat.choices.query);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {reading.error ? <Message text={`Error: ${reading.error}`} tone="danger" /> : null}
      {note ? <Message text={note} /> : null}
      <CodeColours on={session.coloured}>
        <Scroll focused={focused && !writing} follow box={box}>
          {blocks.map((block) => (
            <Body key={block.key} block={block} selected={block.key === selection.key} select={selection.select} menu={(chosen) => void openBlockMenu(chosen, tools)} picture={(images, at) => show({ kind: 'images', images, at })} />
          ))}
        </Scroll>
      </CodeColours>
      <StateStrip state={session.live} cli={session.cli} waits={session.waits} shown={call !== null || openPrompt(chat.rows) !== null} writing={writing} now={chat.now} stop={() => void composer.stop()} />
      {call ? <PermissionAsk key={call.callId} sessionId={sessionId} call={call} focused={focused} typing={chat.typing} look={chat.look} /> : null}
      <Prepared yes={chat.plan} />
      <Held cli={session.cli} writing={writing} waits={session.waits} />
      {session.writable ? <ComposerBox composer={composer} cli={session.cli} focused={focused} writing={writing} attachments={session.attachments} onPress={chat.write} /> : null}
      {below}
    </box>
  );
}
