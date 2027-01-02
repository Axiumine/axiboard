// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the chat while it is read, and what is chosen about how it reads. While the message box is written they are
// its text; while a permission is asked, y, n and the brackets are the question's. "y" alone approves no plan: Enter does.
import type { ChatRow } from '@axiboard/shared/chat/chat-groups';
import { earlierChoices, earlierLabel } from '@axiboard/shared/earlier-messages';
import { useContext, useState } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { PreferencesContext } from '../../ui/preferences';
import { attempt } from '../attempt';
import { answerQuestions, approvePlan, changePlan } from './chat-answers';
import { openBlockMenu, type BlockTools } from './chat-actions';
import { openPrompt, type Block } from './chat-model';
import type { Earlier, Selection } from './chat-select';
import { resume } from './session-actions';

/** How the view shows the conversation: details of the tools, what is unfolded and what is looked for in it. */
export function useReadingChoices() {
  const { dialogs } = useShell();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const find = async (): Promise<void> => {
    const typed = await dialogs.prompt({ title: 'Find in the chat', label: 'Words of a message', verb: 'find', initial: query });
    if (typed !== null) setQuery(typed.trim());
  };
  const unfold = (key: string): void =>
    setOpened((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return { expanded, toggle: () => setExpanded(!expanded), query, find, endFind: () => setQuery(''), opened, unfold };
}

export interface ChatKeys {
  readonly sessionId: string;
  readonly running: boolean;
  /** A message can be written to it: it runs, and it is no plain terminal. */
  readonly writable: boolean;
  /** It works, and can be stopped. */
  readonly working: boolean;
  readonly attachments: boolean;
  readonly rows: readonly ChatRow[];
  /** A permission is asked under the conversation. */
  readonly asked: boolean;
  readonly draft: string;
  readonly write: () => void;
  /** Prepares the yes of the plan: `give` is what Enter does. */
  readonly approve: (give: () => void) => void;
  readonly attach: () => unknown;
  readonly stop: () => unknown;
  readonly choices: ReturnType<typeof useReadingChoices>;
  readonly reading: Earlier;
  readonly blocks: readonly Block[];
  readonly selection: Selection;
  readonly tools: BlockTools;
  /** Previous and next prompt and their list; none when Settings has them off. */
  readonly prompts: readonly KeyBinding[];
}

/** The keys that answer what the CLI's prompt shows. */
function useAnswerKeys({ sessionId, rows, approve }: ChatKeys): KeyBinding[] {
  const { link, dialogs } = useShell();
  const open = openPrompt(rows);
  if (!open) return [];
  if (open.kind === 'question') return [{ key: 'q', label: 'answer', run: () => void answerQuestions(link, dialogs, sessionId, open) }];
  return [
    { key: 'y', label: 'approve plan', run: () => approve(() => void approvePlan(link, dialogs, sessionId, open.id)) },
    { key: 'c', label: 'change plan', run: () => void changePlan(link, dialogs, sessionId, open.id) },
  ];
}

/** The keys that reach the session. */
function useSessionKeys(chat: ChatKeys): KeyBinding[] {
  const { link, dialogs, navigation } = useShell();
  // With them, one that never saved a message is started again as it was.
  const preferences = useContext(PreferencesContext);
  const answers = useAnswerKeys(chat);
  const { sessionId } = chat;
  if (!chat.running) return [{ key: 'r', label: 'resume', run: () => void resume({ link, dialogs, navigation, reload: () => undefined, preferences }, { sessionId, projectPath: '' }) }];
  const terminal: KeyBinding = { key: 't', label: 'terminal', run: () => navigation.open('terminal.live', { sessionId }) };
  if (!chat.writable) return [terminal];
  const keys: KeyBinding[] = [terminal, { key: 'i', label: chat.draft ? 'go on writing' : 'write', run: chat.write }, { key: 'return', run: chat.write }];
  // While a permission is asked, its y and n are the only answers.
  if (chat.asked) return keys;
  if (chat.attachments) keys.push({ key: 'u', label: 'attach', run: () => void chat.attach() });
  if (chat.working) keys.push({ key: 'x', label: 'stop', run: () => void chat.stop() });
  return [...keys, ...answers];
}

/** Asks how many of the earlier messages, and reads them. */
function useEarlierKeys({ reading }: ChatKeys): KeyBinding[] {
  const { dialogs } = useShell();
  const { before } = reading;
  if (!reading.earlier || before === undefined) return [];
  const run = async (): Promise<void> => {
    const choices = earlierChoices(reading.earlier).map((count) => ({ id: String(count), title: earlierLabel(count) }));
    const picked = await dialogs.pick({ title: 'Load earlier messages', choices });
    if (picked !== null) await attempt(dialogs, () => reading.loadEarlier(Number(picked), before));
  };
  return [{ key: 'p', label: 'earlier', run: () => void run() }];
}

const FIRST_LINE = 80;
const MOST_QUOTABLE = 40;

/** "a": Ask an agent about one of the latest messages, or about a text written there. */
function useAskKey({ sessionId, blocks }: ChatKeys): KeyBinding[] {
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

/** The keys on the messages: the one with the bar, or the latest. */
function messageKeys({ blocks, selection, asked, tools }: ChatKeys): KeyBinding[] {
  const target = selection.selected ?? blocks.findLast((block) => block.items);
  const menu: KeyBinding[] = target ? [{ key: 'm', label: 'message', run: () => void openBlockMenu(target, tools) }] : [];
  if (asked) return menu;
  return [{ key: '[', label: 'message up', run: () => selection.step(-1) }, { key: ']', label: 'message down', run: () => selection.step(1) }, ...menu];
}

/** Escape ends the find first, then takes the bar off; with neither it is the shell's. */
function escapeKey({ choices, selection }: ChatKeys): KeyBinding[] {
  if (choices.query) return [{ key: 'escape', label: 'end find', run: choices.endFind }];
  return selection.selected ? [{ key: 'escape', label: 'unselect', run: selection.clear }] : [];
}

export function useChatKeys(focused: boolean, chat: ChatKeys): void {
  const { choices } = chat;
  const reading: KeyBinding[] = [
    { key: 'd', label: choices.expanded ? 'fold' : 'details', run: choices.toggle },
    { key: 'f', label: 'find', run: () => void choices.find() },
  ];
  useKeys(focused, [...useSessionKeys(chat), ...reading, ...escapeKey(chat), ...useEarlierKeys(chat), ...useAskKey(chat), ...messageKeys(chat), ...chat.prompts]);
}
