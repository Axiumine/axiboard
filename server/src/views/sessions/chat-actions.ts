// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with one block of the conversation, as the desktop's Chat offers on its messages and tools: copy it or
// a code block of it, open the files it names at their line, see a tool's details and its change, read a plan and open
// its file, see its pictures, use an interface, ask an agent about it.
import { isFolderPath, pathsInText, planOf, toolFilePath } from '@axiboard/shared/chat/file-refs';
import { diffLines, type DiffLine } from '@axiboard/shared/chat/tool-details';
import type { ChatImage, ChatItem } from '@axiboard/shared/chat/transcript';
import type { FileTarget } from '@axiboard/shared/terminal-links';
import type { Link } from '../../link/link';
import { attempt } from '../../ui/attempt';
import type { Dialogs, Navigation } from '../../ui/contract';
import { contextOf } from '../terminal/link-targets';
import { placeFocus } from '../terminal/open-link';
import { toolDetails, type Block } from './chat-model';
import type { Over } from './chat-over';

export interface BlockTools {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly sessionId: string;
  readonly copy: (text: string) => unknown;
  readonly show: (over: Over) => void;
  /** Unfolds a row, or folds it again. */
  readonly unfold: (key: string) => void;
  readonly opened: ReadonlySet<string>;
}

export interface BlockAction {
  readonly id: string;
  readonly title: string;
  readonly run: () => unknown;
}

/** As many files as the computer resolves in one call. */
const AT_ONCE = 32;
const MOST_CHANGED = 5000;

type Tool = Extract<ChatItem, { kind: 'tool' }>;

const textOfItem = (item: ChatItem): string => (item.kind === 'tool' ? [`${item.name} ${item.summary}`, ...toolDetails(item)].join('\n') : item.text);

interface CodeBlock {
  readonly language: string;
  readonly code: string;
}

/** The fenced code blocks of a Markdown text, one left open too. */
export function codeBlocks(markdown: string): CodeBlock[] {
  const found: CodeBlock[] = [];
  let open: { fence: string; language: string; lines: string[] } | null = null;
  for (const line of markdown.split('\n')) {
    const mark = line.trimStart();
    const opens = mark.startsWith('```') || mark.startsWith('~~~');
    if (!open) {
      if (opens) open = { fence: mark.slice(0, 3), language: mark.slice(3).trim(), lines: [] };
    } else if (mark.startsWith(open.fence)) {
      found.push({ language: open.language, code: open.lines.join('\n') });
      open = null;
    } else open.lines.push(line);
  }
  if (open) found.push({ language: open.language, code: open.lines.join('\n') });
  return found;
}

/** The files a block names: a tool's own, and those written in a message. */
export function filesNamed(items: readonly ChatItem[]): string[] {
  const named = items.flatMap((item) => {
    if (item.kind !== 'tool') return pathsInText(item.text.replaceAll('`', ' ')).flatMap((part) => (typeof part === 'string' ? [] : [part.path]));
    const file = toolFilePath(item.name, item.input);
    return file && !isFolderPath(file) ? [file] : [];
  });
  return [...new Set(named)];
}

function targetsOf(resolved: FileTarget | null | undefined): readonly FileTarget[] {
  if (!resolved) return [];
  if (resolved.choices) return resolved.choices;
  return resolved.filePath ? [resolved] : [];
}

async function openFiles({ link, dialogs, navigation, sessionId }: BlockTools, references: readonly string[]): Promise<void> {
  await attempt(dialogs, async () => {
    const context = await contextOf(link, sessionId, null);
    const answer = await link.computer('resolve-terminal-files', references.slice(0, AT_ONCE), { ...context });
    const files = [answer].flat().flatMap(targetsOf);
    if (!files.length) throw new Error('No file of those names was found.');
    const choices = files.map((file, at) => ({ id: String(at), title: file.label ?? String(file.filePath) }));
    const picked = files.length === 1 ? '0' : await dialogs.pick({ title: 'Open which file?', choices });
    const chosen = files.find((_, at) => String(at) === picked);
    if (chosen) navigation.open('files.session-file', { sessionId, focusOn: placeFocus(chosen) });
  });
}

/** A tool's change as git writes one, for the diff view. */
export function unifiedDiff(path: string, lines: readonly DiffLine[]): string {
  const count = (sign: string): number => lines.filter((line) => line.sign === sign).length;
  const head = [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, `@@ -1,${count('-')} +1,${count('+')} @@`];
  return [...head, ...lines.map((line) => `${line.sign}${line.text}`), ''].join('\n');
}

function changeActions(tool: Tool, { show }: BlockTools): BlockAction[] {
  const { lines } = diffLines(tool.name, tool.input, MOST_CHANGED);
  if (!lines.length) return [];
  const path = toolFilePath(tool.name, tool.input) || 'change';
  return [{ id: 'diff', title: 'View the change', run: () => show({ kind: 'diff', path, diff: unifiedDiff(path, lines) }) }];
}

function planActions(item: ChatItem, tools: BlockTools): BlockAction[] {
  const plan = planOf(item);
  if (!plan) return [];
  const { file, text, title } = plan;
  const opening = file ? [{ id: 'plan-file', title: 'Open the plan file', run: () => openFiles(tools, [file]) }] : [];
  if (!text) return opening;
  return [...opening, { id: 'plan-read', title: 'Read the plan', run: () => tools.show({ kind: 'text', title, text }) }, { id: 'plan-copy', title: 'Copy the plan', run: () => tools.copy(text) }];
}

function interfaceActions({ ui }: Block, { show, copy }: BlockTools): BlockAction[] {
  if (!ui || ui.running) return [];
  const { source } = ui;
  const use = ui.error === null ? [{ id: 'ui', title: 'Open the interface', run: () => show({ kind: 'ui', source }) }] : [];
  return [...use, { id: 'ui-source', title: 'Copy its source', run: () => copy(source) }];
}

const imagesOf = (items: readonly ChatItem[]): ChatImage[] => items.flatMap((item) => ('images' in item ? item.images : []));

function imageActions(items: readonly ChatItem[], { show }: BlockTools): BlockAction[] {
  const images = imagesOf(items);
  if (!images.length) return [];
  const title = images.length === 1 ? 'View the image' : `View the ${images.length} images`;
  return [{ id: 'images', title, run: () => show({ kind: 'images', images, at: 0 }) }];
}

const FOLDED: ReadonlySet<ChatItem['kind']> = new Set(['tool', 'command', 'compact', 'notice', 'thinking']);

/** A message is whole as it is; the rest unfolds. */
function detailActions(block: Block, items: readonly ChatItem[], { unfold, opened }: BlockTools): BlockAction[] {
  if (block.ui || !items.some((item) => FOLDED.has(item.kind))) return [];
  const title = opened.has(block.key) ? 'Fold it' : 'Show the details';
  return [{ id: 'details', title, run: () => unfold(block.key) }];
}

function askActions(text: string, { link, navigation, sessionId }: BlockTools): BlockAction[] {
  if (!link.has('get-agents')) return [];
  return [{ id: 'ask', title: 'Ask an agent about it', run: () => navigation.open('agents.ask', { focusOn: { from: sessionId, text } }) }];
}

/** What each tool of the block offers of its own; where there are several, each says which it is of. */
function toolActions(items: readonly ChatItem[], tools: BlockTools): BlockAction[] {
  const called = items.flatMap((item) => (item.kind === 'tool' ? [item] : []));
  return called.flatMap((item, at) => {
    const own = [...changeActions(item, tools), ...planActions(item, tools)];
    return called.length > 1 ? own.map((action) => ({ ...action, id: `${action.id}-${at}`, title: `${action.title}: ${item.name} ${item.summary}` })) : own;
  });
}

export function blockActions(block: Block, tools: BlockTools): BlockAction[] {
  const items = block.items ?? [];
  const text = items.map(textOfItem).join('\n\n');
  const code = items.flatMap((item) => (item.kind === 'assistant' || item.kind === 'user' ? codeBlocks(item.text) : []));
  const named = (language: string): string => (language ? ` (${language})` : '');
  const copies = code.map(({ language, code }, at) => ({ id: `code-${at}`, title: `Copy code block ${at + 1}${named(language)}`, run: () => tools.copy(code) }));
  const files = filesNamed(items);
  const opening = files.length ? [{ id: 'files', title: 'Open a file it names', run: () => openFiles(tools, files) }] : [];
  return [{ id: 'copy', title: 'Copy text', run: () => tools.copy(text) }, ...copies, ...opening, ...detailActions(block, items, tools), ...toolActions(items, tools), ...interfaceActions(block, tools), ...imageActions(items, tools), ...askActions(text, tools)];
}

export async function openBlockMenu(block: Block, tools: BlockTools): Promise<void> {
  const actions = blockActions(block, tools);
  const picked = await tools.dialogs.pick({ title: 'This message', choices: actions.map(({ id, title }) => ({ id, title })) });
  const chosen = actions.find((action) => action.id === picked);
  if (chosen) await chosen.run();
}
