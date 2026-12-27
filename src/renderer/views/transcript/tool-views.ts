// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the message viewer shows for a tool's call and for a local command
// (entries.ts): each one as a plain description (ToolBlockView). No DOM here,
// but escapeHtml: the strings of `summary` are markup.
import { escapeHtml } from '../../ui/utils';
import type { CollapsibleView, ContentView, DiffLine, JsonlBlock, LocalCommand, ToolBlockView } from './entries';

// ---- Small helpers ----

/** A function or a symbol has no JSON at all. */
const jsonOf = (value: unknown): string | undefined => JSON.stringify(value, null, 2);

function stringify(bodyContent: unknown): string {
  if (typeof bodyContent === 'string') return bodyContent;
  try {
    return jsonOf(bodyContent) ?? '';
  } catch {
    return String(bodyContent);
  }
}

export function makeInlineContent(className: string, bodyContent: unknown): ContentView {
  return { kind: 'inline', className, body: stringify(bodyContent) };
}

export function makeCollapsible(className: string, header: string, bodyContent: unknown, expanded: boolean): CollapsibleView {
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
export const written = (value: unknown): string => String(value);
/** A field of a call's input as it is written: '' when there is none. */
const str = (value: unknown): string => (value ? written(value) : '');
/** A field that is taken apart as a text: anything else throws, and the input is shown as JSON. */
export const textOf = (value: unknown): string => {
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
    const detail = code(shortPath(path)) + ' <span class="jsonl-tool-detail">' + String(lines) + ' lines</span>';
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
    const summary = (type ? '<span class="jsonl-tool-detail">' + escapeHtml(type) + '</span> ' : '') + escapeHtml(desc);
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

/** A text cut to what a summary shows. */
const cut = (text: string): string => (text.length > 80 ? text.slice(0, 80) + '...' : text);
const detail = (text: string): string => ' <span class="jsonl-tool-detail">' + escapeHtml(text) + '</span>';

/** What follows the tool's name: what was typed, pressed or opened. */
function typedDetail(action: string, input: Input): string {
  const text = str(input.text);
  const url = str(input.url);
  if (action === 'type' && text) return ' ' + code(cut(text));
  if (action === 'key' && input.key) return ' ' + code(str(input.key));
  if (action === 'navigate' && url) return ' ' + code(cut(url));
  return '';
}

/** What follows the tool's name: where it clicked, or which way it scrolled. */
function pointedDetail(action: string, input: Input): string {
  if (action === 'click' && (input.x != null || input.selector)) {
    const target = str(input.selector) || `(${String(input.x)}, ${String(input.y)})`;
    return ' ' + code(target);
  }
  if (action === 'scroll') return detail(str(input.direction) || (Number(input.deltaY) > 0 ? 'down' : 'up'));
  return '';
}

/** MCP / computer-use tools with an action field. */
function renderMcpAction(name: string, input: Input): ToolBlockView {
  const action = str(input.action);
  // Short display name: strip mcp__ prefix, take last segment
  const shortName = String(
    name
      .replace(/^mcp__/, '')
      .split('__')
      .pop(),
  );
  const label = ACTION_LABELS[action] || action;
  const summary = '<span class="jsonl-tool-detail">' + escapeHtml(shortName) + '</span>' + typedDetail(action, input) + pointedDetail(action, input);
  const text = str(input.text);
  const content: ContentView[] | null = action === 'javascript_exec' && text ? [{ kind: 'cmd', text }] : null;
  return toolBlock('#c090e0', label, summary, content);
}

export function renderToolUse(block: JsonlBlock): ToolBlockView {
  const name = block.name || 'unknown';
  const input = block.input || {};
  const renderer = Object.hasOwn(toolRenderers, name) ? toolRenderers[name] : undefined;
  if (renderer) {
    try {
      return renderer(input);
    } catch {
      /* the default below */
    }
  }
  if (input.action) {
    try {
      return renderMcpAction(name, input);
    } catch {
      /* the default below */
    }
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
