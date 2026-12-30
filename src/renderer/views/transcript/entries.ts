// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the message viewer shows for a transcript's entries (jsonl-viewer.js):
// the entries merged, their tool calls matched with their results, and each
// entry turned into a plain description (EntryView) that Transcript.tsx renders.
// No DOM here: the strings of `summary` and `html` are markup (tool calls: tool-views.ts).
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
  const inputMatch = combined.match(/<bash-input>([\s\S]*?)<\/bash-input>/);
  if (!inputMatch) return null;
  const cmd = present(inputMatch[1], 'command').trim();
  const stdoutMatch = combined.match(/<bash-stdout>([\s\S]*?)<\/bash-stdout>/);
  const stderrMatch = combined.match(/<bash-stderr>([\s\S]*?)<\/bash-stderr>/);
  const stdout = stdoutMatch ? present(stdoutMatch[1], 'stdout').trim() : '';
  const stderr = stderrMatch ? present(stderrMatch[1], 'stderr').trim() : '';
  const output = [stdout, stderr].filter(Boolean).join('\n');
  return { cmd, output };
}

/** Merge consecutive local command entries (separate JSONL entries for caveat, bash-input, stdout/stderr). */
export function mergeLocalCommandEntries(entries: JsonlEntry[]): JsonlEntry[] {
  const result: JsonlEntry[] = [];
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i];
    const text = getEntryText(entry);

    // Look for a local-command-caveat or bash-input entry
    if (text && (/<local-command-caveat>/.test(text) || /<bash-input>/.test(text))) {
      // Gather consecutive entries that are part of this local command
      let combined = '';
      const start = i;
      while (i < entries.length) {
        const t = getEntryText(entries[i]);
        if (!t) break;
        // Stop if we hit a non-local-command entry (no XML tags we recognize)
        if (i > start && !/<bash-input>|<bash-stdout>|<bash-stderr>|<local-command-caveat>/.test(t)) break;
        combined += t + '\n';
        i++;
        // Stop after we've seen stdout or stderr (end of command)
        if (/<\/bash-stdout>|<\/bash-stderr>/.test(t)) break;
      }

      const local = localCommandOf(combined);
      if (local) {
        // Create a synthetic entry
        result.push({ _localCmd: local, type: 'local-command' });
      } else {
        // Couldn't parse, keep original entries
        result.push(...entries.slice(start, i));
      }
    } else {
      result.push(...entries.slice(i, i + 1));
      i++;
    }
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

export function extractImages(data: unknown): { src: string }[] {
  const images: { src: string }[] = [];
  if (!data) return images;

  // String result — may contain JSON with image data
  if (typeof data === 'string') {
    // Look for {"type":"image","source":... } JSON in the string
    const imgMatches = data.matchAll(/\{"type"\s*:\s*"image"\s*,\s*"source"\s*:\s*\{[^}]*"data"\s*:\s*"([^"]+)"[^}]*}/g);
    for (const m of imgMatches) {
      const base64 = m[1];
      // Detect media type from the JSON or default to jpeg
      const mediaMatch = m[0].match(/"media_type"\s*:\s*"([^"]+)"/);
      const mediaType = mediaMatch ? mediaMatch[1] : 'image/jpeg';
      images.push({ src: `data:${mediaType};base64,${base64}` });
    }
    return images;
  }

  // Array of content blocks
  if (Array.isArray(data)) {
    for (const block of data as JsonlBlock[]) {
      if (block.type === 'image' && block.source?.data) {
        const mediaType = block.source.media_type || 'image/jpeg';
        images.push({ src: `data:${mediaType};base64,${block.source.data}` });
      }
    }
  }
  return images;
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
    const content = textOf(entry.content || '');
    const cmdMatch = content.match(/<command-name>(.*?)<\/command-name>/);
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
  const imgMatch = text.match(/^\[Image:\s*source:\s*([^\]]+)]$/);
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
  return { kind: 'tool', block: wanted && block.id === wanted ? { ...tool, isFound: true } : tool };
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

/** Everything the viewer shows for `rawEntries`, in order; the call with the id `wanted`, if there is one, is marked. */
export function describeEntries(rawEntries: JsonlEntry[], wanted?: string): EntryView[] {
  // Merge consecutive local command entries (caveat + bash-input + stdout/stderr)
  const entries = mergeLocalCommandEntries(rawEntries);

  // Build tool_use_id → result content map so results render under their tool call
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

  const views: EntryView[] = [];
  for (const entry of entries) {
    const view = describeEntry(entry, toolResultMap, wanted);
    if (view) views.push(view);
  }
  return views;
}

export { renderJsonlText };
export { renderLocalCommand, renderToolUse, shortPath } from './tool-views';
