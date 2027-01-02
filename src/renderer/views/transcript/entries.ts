// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the message viewer shows for a transcript's entries (jsonl-viewer.js):
// the entries merged, their tool calls matched with their results, and each
// entry turned into a plain description (EntryView) that Transcript.tsx renders.
// No DOM here: the strings of `summary` and `html` are markup (tool calls: tool-views.ts).
import { isFolderPath, toolFilePath } from '../../../../shared/src/chat/file-refs';
import type { JsonlEntry, LocalCommand } from '../../../common/ipc/p3-answers';
import { present } from '../../../common/present';
import { isObject } from '../../../common/unknown-values';
import { renderJsonlText } from './text';
import { makeCollapsible, makeInlineContent, renderLocalCommand, renderToolUse, textOf, written } from './tool-views';

export type { JsonlEntry, LocalCommand };

/** A content block of a message. */
export interface JsonlBlock {
  type?: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  output?: unknown;
  source?: { data?: string; media_type?: string };
  _localCmd?: LocalCommand;
}

// ---- What the viewer draws ----

/** A line of an Edit's diff. */
export interface DiffLine {
  sign: '-' | '+';
  text: string;
}

export interface CollapsibleView {
  kind: 'collapsible';
  className: string;
  header: string;
  body: string;
  expanded: boolean;
}

/** What goes in a tool block's content area. */
export type ContentView = CollapsibleView | { kind: 'cmd'; text: string } | { kind: 'diff'; lines: DiffLine[] } | { kind: 'inline'; className: string; body: string } | { kind: 'screenshot'; src: string; alt?: string };

export interface ToolBlockView {
  color: string;
  label: string;
  /** Markup, or null for none. */
  summary: string | null;
  /** null: no content area at all (an empty one is [] ). */
  content: ContentView[] | null;
  isFound?: true; // the call the viewer was opened for
  /** The file the call read or changed, to be opened from its row. */
  file?: string;
}

export type ItemView = CollapsibleView | { kind: 'text'; html: string } | { kind: 'image'; src: string } | { kind: 'tool'; block: ToolBlockView };

export type MetaView = { kind: 'title'; title: string } | { kind: 'duration'; ms: number; time: string } | { kind: 'command'; cmd: string; time: string } | { kind: 'bash'; elapsed: string; output: string | null };

export type EntryView = { kind: 'tool'; block: ToolBlockView } | { kind: 'meta'; meta: MetaView } | { kind: 'message'; visual: 'user' | 'assistant'; items: ItemView[] };

/** tool_use_id -> the result's content; a result is taken out of it when its call claims it. */
export type ToolResultMap = Map<string, unknown>;

// ---- Local commands ----

export function getEntryText(entry: JsonlEntry | null | undefined): string | null {
  if (!entry) return null;
  const content = entry.message?.content || entry.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return (content as JsonlBlock[])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
  }
  return null;
}

function localCommandOf(combined: string): LocalCommand | null {
  const inputMatch = /<bash-input>([\s\S]*?)<\/bash-input>/.exec(combined);
  if (!inputMatch) return null;
  const cmd = present(inputMatch[1], 'command').trim();
  const stdoutMatch = /<bash-stdout>([\s\S]*?)<\/bash-stdout>/.exec(combined);
  const stderrMatch = /<bash-stderr>([\s\S]*?)<\/bash-stderr>/.exec(combined);
  const stdout = stdoutMatch ? present(stdoutMatch[1], 'stdout').trim() : '';
  const stderr = stderrMatch ? present(stderrMatch[1], 'stderr').trim() : '';
  const output = [stdout, stderr].filter(Boolean).join('\n');
  return { cmd, output };
}

/** Whether an entry's text starts a local command: a local-command-caveat or a bash-input. */
const startsLocalCommand = (text: string): boolean => /<local-command-caveat>/.test(text) || /<bash-input>/.test(text);

/** The text of the consecutive entries of the local command that starts at `start`, and where they end. */
function gatherLocalCommand(entries: JsonlEntry[], start: number): { combined: string; end: number } {
  let combined = '';
  let end = start;
  while (end < entries.length) {
    const t = getEntryText(entries[end]);
    if (!t) break;
    // Stop if we hit a non-local-command entry (no XML tags we recognize)
    if (end > start && !/<bash-input>|<bash-stdout>|<bash-stderr>|<local-command-caveat>/.test(t)) break;
    combined += t + '\n';
    end++;
    // Stop after we've seen stdout or stderr (end of command)
    if (/<\/bash-stdout>|<\/bash-stderr>/.test(t)) break;
  }
  return { combined, end };
}

/** Merge consecutive local command entries (separate JSONL entries for caveat, bash-input, stdout/stderr). */
export function mergeLocalCommandEntries(entries: JsonlEntry[]): JsonlEntry[] {
  const result: JsonlEntry[] = [];
  let i = 0;
  while (i < entries.length) {
    const text = getEntryText(entries[i]);
    if (!text || !startsLocalCommand(text)) {
      result.push(...entries.slice(i, i + 1));
      i++;
      continue;
    }
    const { combined, end } = gatherLocalCommand(entries, i);
    const local = localCommandOf(combined);
    // A synthetic entry for the command; what could not be parsed stays as it was.
    if (local) result.push({ _localCmd: local, type: 'local-command' });
    else result.push(...entries.slice(i, end));
    i = end;
  }
  return result;
}

/** Merge local command blocks within a single entry's text blocks. */
export function mergeLocalCommandBlocks(blocks: JsonlBlock[]): JsonlBlock[] {
  // Check if any text block contains <bash-input>
  const hasLocalCmd = blocks.some((b) => b.type === 'text' && b.text && /<bash-input>/.test(b.text));
  if (!hasLocalCmd) return blocks;

  // Concatenate all text blocks to find the full command structure
  let combined = '';
  for (const b of blocks) {
    if (b.type === 'text' && b.text) combined += b.text + '\n';
  }

  const local = localCommandOf(combined);
  if (!local) return blocks;

  // Replace all text blocks with a single merged one
  const merged: JsonlBlock = { type: 'text', text: combined, _localCmd: local };
  const result: JsonlBlock[] = [];
  let replacedText = false;
  for (const b of blocks) {
    if (b.type === 'text') {
      if (!replacedText) {
        result.push(merged);
        replacedText = true;
      }
      // skip other text blocks
    } else {
      result.push(b);
    }
  }
  return result;
}

// ---- Tool results ----

/** The images written as JSON in a result that is text: {"type":"image","source":...}. */
function imagesInText(data: string): { src: string }[] {
  const images: { src: string }[] = [];
  const imgMatches = data.matchAll(/\{"type"\s*:\s*"image"\s*,\s*"source"\s*:\s*\{[^}]*"data"\s*:\s*"([^"]+)"[^}]*}/g);
  for (const m of imgMatches) {
    const base64 = m[1];
    // Detect media type from the JSON or default to jpeg
    const mediaMatch = /"media_type"\s*:\s*"([^"]+)"/.exec(m[0]);
    const mediaType = mediaMatch ? mediaMatch[1] : 'image/jpeg';
    images.push({ src: `data:${mediaType};base64,${base64}` });
  }
  return images;
}

/** The images among the content blocks of a result. */
function imagesInBlocks(blocks: JsonlBlock[]): { src: string }[] {
  const images: { src: string }[] = [];
  for (const block of blocks) {
    if (block.type === 'image' && block.source?.data) {
      const mediaType = block.source.media_type || 'image/jpeg';
      images.push({ src: `data:${mediaType};base64,${block.source.data}` });
    }
  }
  return images;
}

export function extractImages(data: unknown): { src: string }[] {
  if (!data) return [];
  if (typeof data === 'string') return imagesInText(data);
  return Array.isArray(data) ? imagesInBlocks(data as JsonlBlock[]) : [];
}

export function extractResultText(data: unknown): string | null {
  if (!data) return null;
  if (typeof data === 'string') {
    // Strip the image JSON blobs from the display text
    const cleaned = data.replace(/\{"type"\s*:\s*"image"\s*,\s*"source"\s*:\s*\{[^}]*}\s*}/g, '').trim();
    return cleaned || null;
  }
  if (Array.isArray(data)) {
    const texts = (data as JsonlBlock[]).filter((b) => b.type === 'text' || b.text).map((b) => b.text || JSON.stringify(b));
    return texts.length ? texts.join('\n') : null;
  }
  return JSON.stringify(data, null, 2);
}

/** A tool result as what goes in the content area: its text, then its images. */
function toolResultParts(resultData: unknown): ContentView[] {
  const parts: ContentView[] = [];
  const images = extractImages(resultData);
  const textParts = extractResultText(resultData);
  if (textParts) parts.push(makeInlineContent('jsonl-tool-result', textParts));
  for (const img of images) parts.push({ kind: 'screenshot', src: img.src });
  return parts;
}

/** A system line: how long a turn took, or a command of the CLI's; null for the others. */
function systemView(entry: JsonlEntry, timeStr: string): EntryView | null {
  if (entry.subtype === 'turn_duration') return { kind: 'meta', meta: { kind: 'duration', ms: Number(entry.durationMs), time: timeStr } };
  if (entry.subtype === 'local_command') {
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one lazy run on a line of the user's own transcript, up to a fixed word
    const content = textOf(entry.content || '');
    const cmdMatch = /<command-name>(.*?)<\/command-name>/.exec(content);
    const cmd = cmdMatch ? present(cmdMatch[1], 'command name') : content || 'unknown';
    return { kind: 'meta', meta: { kind: 'command', cmd, time: timeStr } };
  }
  return null;
}

/** A progress line: only a command's output is shown, the noisy types are not. */
function progressView(entry: JsonlEntry): EntryView | null {
  const data = entry.data;
  if (!isObject(data) || data.type !== 'bash_progress') return null;
  const elapsed = data.elapsedTimeSeconds ? ` (${written(data.elapsedTimeSeconds)}s, ${written(data.totalLines || 0)} lines)` : '';
  const output = data.fullOutput || data.output;
  return { kind: 'meta', meta: { kind: 'bash', elapsed, output: output ? written(output) : null } };
}

type Message = { role: 'user' | 'assistant'; blocks: JsonlBlock[] };

const speaks = (entry: JsonlEntry, role: 'user' | 'assistant'): boolean => entry.type === role || (entry.type === 'message' && entry.role === role);

/** Who wrote a message and its blocks; null for an entry that is not one, or has no content. */
function messageIn(entry: JsonlEntry): Message | null {
  const role = speaks(entry, 'user') ? 'user' : 'assistant';
  if (role === 'assistant' && !speaks(entry, 'assistant')) return null;
  const content: unknown = entry.message?.content || entry.content;
  if (!content) return null;
  if (typeof content === 'string') return { role, blocks: [{ type: 'text', text: content }] };
  return Array.isArray(content) ? { role, blocks: content as JsonlBlock[] } : null;
}

/** A text block, its `text` trimmed. */
function textItem(block: JsonlBlock, text: string): ItemView {
  // Render merged local command as a tool block
  if (block._localCmd) return { kind: 'tool', block: renderLocalCommand(block._localCmd) };
  // Render [Image: source: /path] as an inline image if the entire block is just that
  // The blanks around the path are trimmed below: a `\s*` before it would be tried against the path's own in turn.
  const imgMatch = /^\[Image:\s*source:([^\]]+)]$/.exec(text);
  if (imgMatch) return { kind: 'image', src: 'file://' + present(imgMatch[1], 'image path').trim() };
  return { kind: 'text', html: renderJsonlText(text) };
}

/** A tool call, its matched result in its content area. */
function toolItem(block: JsonlBlock, toolResultMap?: ToolResultMap | null, wanted?: string): ItemView {
  const tool = renderToolUse(block);
  if (block.id && toolResultMap && toolResultMap.has(block.id)) {
    const resultData = toolResultMap.get(block.id);
    toolResultMap.delete(block.id); // mark as claimed
    tool.content = [...(tool.content || []), ...toolResultParts(resultData)];
  }
  const file = toolFilePath(block.name ?? '', block.input);
  const marks = { ...(wanted && block.id === wanted && { isFound: true as const }), ...(file && !isFolderPath(file) && { file }) };
  return { kind: 'tool', block: { ...tool, ...marks } };
}

/** A result on its own; null when a call above has claimed it. */
function resultItem(block: JsonlBlock, toolResultMap?: ToolResultMap | null): ItemView | null {
  if (block.tool_use_id && toolResultMap && !toolResultMap.has(block.tool_use_id)) return null;
  const resultContent = block.content || block.output || '';
  return makeCollapsible('jsonl-tool-result', 'Tool Result', resultContent, false);
}

/** What one block of a message shows, or null when it shows nothing. */
function itemOf(block: JsonlBlock, toolResultMap?: ToolResultMap | null, wanted?: string): ItemView | null {
  if (block.type === 'thinking' && block.thinking) return makeCollapsible('jsonl-thinking', 'Thinking', block.thinking, false);
  if (block.type === 'text' && block.text && block.text.trim()) return textItem(block, block.text.trim());
  if (block.type === 'tool_use') return toolItem(block, toolResultMap, wanted);
  return block.type === 'tool_result' ? resultItem(block, toolResultMap) : null;
}

/** A user's or an assistant's message. */
function messageView(entry: JsonlEntry, toolResultMap?: ToolResultMap | null, wanted?: string): EntryView | null {
  const message = messageIn(entry);
  if (!message) return null;
  // Detect local command execution across multiple text blocks and merge
  const blocks = mergeLocalCommandBlocks(message.blocks);
  // User messages that are purely tool results get assistant styling
  const isToolResultOnly = message.role === 'user' && blocks.every((b) => b.type === 'tool_result');
  const visual = isToolResultOnly ? 'assistant' : message.role;
  const items = blocks.map((block) => itemOf(block, toolResultMap, wanted)).filter((item): item is ItemView => item !== null);
  if (!items.length) return null; // no visible content
  return { kind: 'message', visual, items };
}

// ---- Entries ----

/** What one entry shows, or null when it shows nothing. Takes the results its calls claim out of `toolResultMap`. */
export function describeEntry(entry: JsonlEntry, toolResultMap?: ToolResultMap | null, wanted?: string): EntryView | null {
  // Synthetic local command entry from mergeLocalCommandEntries
  if (entry._localCmd) return { kind: 'tool', block: renderLocalCommand(entry._localCmd) };

  const ts = entry.timestamp;
  const timeStr = ts ? new Date(ts).toLocaleTimeString() : '';

  if (entry.type === 'custom-title') return { kind: 'meta', meta: { kind: 'title', title: entry.customTitle || '' } };
  if (entry.type === 'system') return systemView(entry, timeStr);
  if (entry.type === 'progress') return progressView(entry);
  return messageView(entry, toolResultMap, wanted);
}

/** tool_use_id -> the result's content, so that a result is drawn under its tool call. */
function resultsOf(entries: JsonlEntry[]): ToolResultMap {
  const toolResultMap: ToolResultMap = new Map();
  for (const entry of entries) {
    const blocks = entry.message?.content || entry.content;
    if (!Array.isArray(blocks)) continue;
    for (const block of blocks as JsonlBlock[]) {
      if (block.type === 'tool_result' && block.tool_use_id) {
        toolResultMap.set(block.tool_use_id, block.content || block.output || '');
      }
    }
  }
  return toolResultMap;
}

/** Everything the viewer shows for `rawEntries`, in order; the call with the id `wanted`, if there is one, is marked. */
export function describeEntries(rawEntries: JsonlEntry[], wanted?: string): EntryView[] {
  // Merge consecutive local command entries (caveat + bash-input + stdout/stderr)
  const entries = mergeLocalCommandEntries(rawEntries);

  const toolResultMap = resultsOf(entries);
  const views: EntryView[] = [];
  for (const entry of entries) {
    const view = describeEntry(entry, toolResultMap, wanted);
    if (view) views.push(view);
  }
  return views;
}

export { renderJsonlText };
export { renderLocalCommand, renderToolUse, shortPath } from './tool-views';
