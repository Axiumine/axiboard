// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the message viewer shows for a transcript's entries (jsonl-viewer.js):
// the entries merged, their tool calls matched with their results, and each
// entry turned into a plain description (EntryView) that Transcript.tsx renders.
// No DOM here, but escapeHtml: the strings of `summary` and `html` are markup.
import type { JsonlEntry, LocalCommand } from '../../../common/ipc/p3-answers';
import { isObject } from '../../../common/unknown-values';
import { escapeHtml } from '../../ui/utils';
import { formatDuration, renderJsonlText } from './text';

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
export interface DiffLine { sign: '-' | '+'; text: string }

export interface CollapsibleView {
  kind: 'collapsible';
  className: string;
  header: string;
  body: string;
  expanded: boolean;
}

/** What goes in a tool block's content area. */
export type ContentView =
  | CollapsibleView
  | { kind: 'cmd'; text: string }
  | { kind: 'diff'; lines: DiffLine[] }
  | { kind: 'inline'; className: string; body: string }
  | { kind: 'screenshot'; src: string; alt?: string };

export interface ToolBlockView {
  color: string;
  label: string;
  /** Markup, or null for none. */
  summary: string | null;
  /** null: no content area at all (an empty one is [] ). */
  content: ContentView[] | null;
  isFound?: true; // the call the viewer was opened for
}

export type ItemView =
  | CollapsibleView
  | { kind: 'text'; html: string }
  | { kind: 'image'; src: string }
  | { kind: 'tool'; block: ToolBlockView };

export type MetaView =
  | { kind: 'title'; title: string }
  | { kind: 'duration'; ms: number; time: string }
  | { kind: 'command'; cmd: string; time: string }
  | { kind: 'bash'; elapsed: string; output: string | null };

export type EntryView =
  | { kind: 'tool'; block: ToolBlockView }
  | { kind: 'meta'; meta: MetaView }
  | { kind: 'message'; visual: 'user' | 'assistant'; items: ItemView[] };

/** tool_use_id -> the result's content; a result is taken out of it when its call claims it. */
export type ToolResultMap = Map<string, unknown>;

// ---- Small helpers ----

function stringify(bodyContent: unknown): string {
  if (typeof bodyContent === 'string') return bodyContent;
  try { return JSON.stringify(bodyContent, null, 2) ?? ''; } catch { return String(bodyContent); }
}

function makeInlineContent(className: string, bodyContent: unknown): ContentView {
  return { kind: 'inline', className, body: stringify(bodyContent) };
}

function makeCollapsible(className: string, header: string, bodyContent: unknown, expanded: boolean): CollapsibleView {
  return { kind: 'collapsible', className, header, body: stringify(bodyContent), expanded };
}

const code = (text: string): string => '<code>' + escapeHtml(text) + '</code>';

function toolBlock(color: string, label: string, summary: string | null, content: ContentView[] | null): ToolBlockView {
  return { color, label, summary: summary || null, content };
}

export function shortPath(p: string | undefined): string {
  return (p || '').split('/').slice(-3).join('/');
}

type Input = Record<string, unknown>;
/** Any value as a text, as a template writes it. */
const written = (value: unknown): string => String(value);
/** A field of a call's input as it is written: '' when there is none. */
const str = (value: unknown): string => (value ? written(value) : '');
/** A field that is taken apart as a text: anything else throws, and the input is shown as JSON. */
const textOf = (value: unknown): string => {
  if (typeof value !== 'string') throw new TypeError('Not a text');
  return value;
};
/** `a + b` as the log has them: two numbers add up; anything else (a model may write "10") goes one after the other. */
const sum = (a: unknown, b: unknown): string => (typeof a === 'number' && typeof b === 'number' ? String(a + b) : String(a) + String(b));

// ---- Tool calls ----

const toolRenderers: Record<string, (input: Input) => ToolBlockView> = {
  Read(input) {
    const path = textOf(input.file_path || '');
    let range = '';
    if (input.offset || input.limit) {
      const start = input.offset || 0;
      range = input.limit ? `:${written(start)}-${sum(start, input.limit)}` : `:${written(start)}`;
    }
    return toolBlock('#8888a0', 'Read', code(shortPath(path) + range), null);
  },

  Edit(input) {
    const path = textOf(input.file_path || '');
    let content: ContentView[] | null = null;
    if (input.old_string != null && input.new_string != null) {
      const lines: DiffLine[] = [];
      for (const line of textOf(input.old_string).split('\n')) lines.push({ sign: '-', text: line });
      for (const line of textOf(input.new_string).split('\n')) lines.push({ sign: '+', text: line });
      content = [{ kind: 'diff', lines }];
    }
    return toolBlock('#e0a040', 'Edit', code(shortPath(path)), content);
  },

  Write(input) {
    const path = textOf(input.file_path || '');
    const lines = textOf(input.content || '').split('\n').length;
    const detail = code(shortPath(path)) + ' <span class="jsonl-tool-detail">' + lines + ' lines</span>';
    let content: ContentView[] | null = null;
    if (input.content) content = [makeCollapsible('jsonl-tool-result', 'Content', input.content, true)];
    return toolBlock('#60c060', 'Write', detail, content);
  },

  Bash(input) {
    const cmd = str(input.command);
    return toolBlock('#80c0e0', 'Bash', null, [{ kind: 'cmd', text: cmd }]);
  },

  Grep(input) {
    const pattern = str(input.pattern);
    const path = input.path;
    const sp = path ? shortPath(textOf(path)) : '';
    return toolBlock('#c090e0', 'Grep', code(pattern + (sp ? ' in ' + sp : '')), null);
  },

  Glob(input) {
    return toolBlock('#c090e0', 'Glob', code(str(input.pattern)), null);
  },

  Agent(input) {
    const desc = str(input.description);
    const type = str(input.subagent_type);
    const summary = (type ? '<span class="jsonl-tool-detail">' + escapeHtml(type) + '</span> ' : '')
      + escapeHtml(desc);
    return toolBlock('#f0a050', 'Agent', summary, null);
  },
};

const ACTION_LABELS: Record<string, string> = {
  type: 'Type',
  screenshot: 'Screenshot',
  click: 'Click',
  scroll: 'Scroll',
  hover: 'Hover',
  drag: 'Drag',
  key: 'Key',
  wait: 'Wait',
  javascript_exec: 'JS Exec',
  navigate: 'Navigate',
};

/** MCP / computer-use tools with an action field. */
function renderMcpAction(name: string, input: Input): ToolBlockView {
  const action = str(input.action);
  // Short display name: strip mcp__ prefix, take last segment
  const shortName = String(name.replace(/^mcp__/, '').split('__').pop());
  const label = ACTION_LABELS[action] || action;
  let summary = '<span class="jsonl-tool-detail">' + escapeHtml(shortName) + '</span>';
  let content: ContentView[] | null = null;
  const text = str(input.text);
  const url = str(input.url);

  if (action === 'type' && text) {
    summary += ' ' + code(text.length > 80 ? text.slice(0, 80) + '...' : text);
  } else if (action === 'click' && (input.x != null || input.selector)) {
    const target = str(input.selector) || `(${String(input.x)}, ${String(input.y)})`;
    summary += ' ' + code(target);
  } else if (action === 'key' && input.key) {
    summary += ' ' + code(str(input.key));
  } else if (action === 'navigate' && url) {
    summary += ' ' + code(url.length > 80 ? url.slice(0, 80) + '...' : url);
  } else if (action === 'scroll') {
    const dir = str(input.direction) || (Number(input.deltaY) > 0 ? 'down' : 'up');
    summary += ' <span class="jsonl-tool-detail">' + escapeHtml(dir) + '</span>';
  } else if (action === 'javascript_exec' && text) {
    content = [{ kind: 'cmd', text }];
  }

  return toolBlock('#c090e0', label, summary, content);
}

export function renderToolUse(block: JsonlBlock): ToolBlockView {
  const name = block.name || 'unknown';
  const input = block.input || {};
  const renderer = Object.hasOwn(toolRenderers, name) ? toolRenderers[name] : undefined;
  if (renderer) {
    try { return renderer(input); } catch { /* the default below */ }
  }
  if (input.action) {
    try { return renderMcpAction(name, input); } catch { /* the default below */ }
  }
  // Default: collapsible JSON
  return toolBlock('#8888a0', name, '', [makeCollapsible('jsonl-tool-result', 'Input', input, true)]);
}

/** A local command (! prefix) as a tool block. */
export function renderLocalCommand({ cmd, output }: LocalCommand): ToolBlockView {
  const content: ContentView[] = [{ kind: 'cmd', text: cmd }];
  if (output) content.push({ kind: 'cmd', text: output });
  return toolBlock('#80c0e0', 'Bash', '<span class="jsonl-tool-detail">local</span>', content);
}

// ---- Local commands ----

export function getEntryText(entry: JsonlEntry | null | undefined): string | null {
  if (!entry) return null;
  const content = entry.message?.content || entry.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return (content as JsonlBlock[]).filter(b => b.type === 'text').map(b => b.text).join('\n');
  }
  return null;
}

function localCommandOf(combined: string): LocalCommand | null {
  const inputMatch = combined.match(/<bash-input>([\s\S]*?)<\/bash-input>/);
  if (!inputMatch) return null;
  const cmd = inputMatch[1].trim();
  const stdoutMatch = combined.match(/<bash-stdout>([\s\S]*?)<\/bash-stdout>/);
  const stderrMatch = combined.match(/<bash-stderr>([\s\S]*?)<\/bash-stderr>/);
  const stdout = stdoutMatch ? stdoutMatch[1].trim() : '';
  const stderr = stderrMatch ? stderrMatch[1].trim() : '';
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
        for (let j = start; j < i; j++) result.push(entries[j]);
      }
    } else {
      result.push(entry);
      i++;
    }
  }
  return result;
}

/** Merge local command blocks within a single entry's text blocks. */
export function mergeLocalCommandBlocks(blocks: JsonlBlock[]): JsonlBlock[] {
  // Check if any text block contains <bash-input>
  const hasLocalCmd = blocks.some(b => b.type === 'text' && b.text && /<bash-input>/.test(b.text));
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
    const texts = (data as JsonlBlock[]).filter(b => b.type === 'text' || b.text).map(b => b.text || JSON.stringify(b));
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

// ---- Entries ----

/** What one entry shows, or null when it shows nothing. Takes the results its calls claim out of `toolResultMap`. */
export function describeEntry(entry: JsonlEntry, toolResultMap?: ToolResultMap | null, wanted?: string): EntryView | null {
  // Synthetic local command entry from mergeLocalCommandEntries
  if (entry._localCmd) return { kind: 'tool', block: renderLocalCommand(entry._localCmd) };

  const ts = entry.timestamp;
  const timeStr = ts ? new Date(ts).toLocaleTimeString() : '';

  // --- custom-title ---
  if (entry.type === 'custom-title') return { kind: 'meta', meta: { kind: 'title', title: entry.customTitle || '' } };

  // --- system entries ---
  if (entry.type === 'system') {
    if (entry.subtype === 'turn_duration') return { kind: 'meta', meta: { kind: 'duration', ms: Number(entry.durationMs), time: timeStr } };
    if (entry.subtype === 'local_command') {
      const content = textOf(entry.content || '');
      const cmdMatch = content.match(/<command-name>(.*?)<\/command-name>/);
      const cmd = cmdMatch ? cmdMatch[1] : content || 'unknown';
      return { kind: 'meta', meta: { kind: 'command', cmd, time: timeStr } };
    }
    return null;
  }

  // --- progress entries ---
  if (entry.type === 'progress') {
    const data = entry.data;
    if (!isObject(data)) return null;
    if (data.type === 'bash_progress') {
      const elapsed = data.elapsedTimeSeconds ? ` (${written(data.elapsedTimeSeconds)}s, ${written(data.totalLines || 0)} lines)` : '';
      const output = data.fullOutput || data.output;
      return { kind: 'meta', meta: { kind: 'bash', elapsed, output: output ? written(output) : null } };
    }
    // Skip noisy progress types
    return null;
  }

  // --- user / assistant messages ---
  let role: 'user' | 'assistant';
  let contentBlocks: unknown;
  if (entry.type === 'user' || (entry.type === 'message' && entry.role === 'user')) {
    role = 'user';
    contentBlocks = entry.message?.content || entry.content;
  } else if (entry.type === 'assistant' || (entry.type === 'message' && entry.role === 'assistant')) {
    role = 'assistant';
    contentBlocks = entry.message?.content || entry.content;
  } else {
    return null;
  }

  if (!contentBlocks) return null;
  if (typeof contentBlocks === 'string') contentBlocks = [{ type: 'text', text: contentBlocks }];
  if (!Array.isArray(contentBlocks)) return null;

  // Detect local command execution across multiple text blocks and merge
  const blocks = mergeLocalCommandBlocks(contentBlocks as JsonlBlock[]);

  // User messages that are purely tool results get assistant styling
  const isToolResultOnly = role === 'user' && blocks.every(b => b.type === 'tool_result');
  const visual = isToolResultOnly ? 'assistant' : role;

  const items: ItemView[] = [];
  for (const block of blocks) {
    if (block.type === 'thinking' && block.thinking) {
      items.push(makeCollapsible('jsonl-thinking', 'Thinking', block.thinking, false));
    } else if (block.type === 'text' && block.text && block.text.trim()) {
      // Render merged local command as a tool block
      if (block._localCmd) {
        items.push({ kind: 'tool', block: renderLocalCommand(block._localCmd) });
        continue;
      }
      // Render [Image: source: /path] as an inline image if the entire block is just that
      const imgMatch = block.text.trim().match(/^\[Image:\s*source:\s*([^\]]+)]$/);
      if (imgMatch) {
        items.push({ kind: 'image', src: 'file://' + imgMatch[1].trim() });
        continue;
      }
      items.push({ kind: 'text', html: renderJsonlText(block.text.trim()) });
    } else if (block.type === 'tool_use') {
      const tool = renderToolUse(block);
      // Attach matched tool result into the tool block's content area
      if (block.id && toolResultMap && toolResultMap.has(block.id)) {
        const resultData = toolResultMap.get(block.id);
        toolResultMap.delete(block.id); // mark as claimed
        tool.content = [...(tool.content || []), ...toolResultParts(resultData)];
      }
      items.push({ kind: 'tool', block: wanted && block.id === wanted ? { ...tool, isFound: true } : tool });
    } else if (block.type === 'tool_result') {
      // Skip if already claimed by a tool_use above
      if (block.tool_use_id && toolResultMap && !toolResultMap.has(block.tool_use_id)) continue;
      const resultContent = block.content || block.output || '';
      items.push(makeCollapsible('jsonl-tool-result', 'Tool Result', resultContent, false));
    }
  }

  if (!items.length) return null; // no visible content
  return { kind: 'message', visual, items };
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

export { formatDuration, renderJsonlText };
