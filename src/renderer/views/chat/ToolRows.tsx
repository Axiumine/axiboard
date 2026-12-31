// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Tool calls: one row per call, opened for what it did; a group of calls in a
// row as one card; and the assistant's thinking, folded.
import { toolKind } from '../../../../shared/src/chat/chat-groups';
import type { ToolItem } from '../../../../shared/src/chat/chat-groups';
import { isFolderPath, toolFilePath } from '../../../../shared/src/chat/file-refs';
import { commandOf, diffLines } from '../../../../shared/src/chat/tool-details';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { foldAttributes, useFold } from './fold';
import { ResultImage } from './ImageTiles';
import { openFileRef } from './open-file';

/** A shorter name for an MCP tool: "mcp__browser__screenshot" reads "screenshot". */
export const toolName = (name: string) => (name.startsWith('mcp__') ? name.split('__').slice(2).join('__') || name : name);

/** What a tool's details show besides its output: its kind, the lines an edit changed, the command it ran. */
function detailsParts(tool: ToolItem) {
  const kind = toolKind(tool.name);
  const diff = kind === 'edit' || kind === 'write' ? diffLines(tool.name, tool.input) : null;
  const command = kind === 'command' ? commandOf(tool.input) : '';
  return { kind, diff, command };
}

type DetailsParts = ReturnType<typeof detailsParts>;

/** Whether there is nothing to show of the tool but its summary. */
const hasNoDetails = (tool: ToolItem, { command, diff }: DetailsParts): boolean => !tool.result && !command && !diff?.lines.length && !tool.images;

/** The lines an edit changed, as text: none when there is no such line. */
function diffText(diff: DetailsParts['diff']): string[] {
  if (!diff || !diff.lines.length) return [];
  const lines = diff.lines.map((line) => `${line.sign}  ${line.text}`);
  if (diff.more) lines.push(`${diff.more} more lines`);
  return lines;
}

/** How many lines a read took, else the tool's output (an edit that shows its lines gives it only when it failed). */
function outputText(tool: ToolItem, { kind, diff }: DetailsParts): string | undefined {
  if (kind === 'read' && !tool.error && tool.lines) return `Read ${tool.lines} ${tool.lines === 1 ? 'line' : 'lines'}`;
  return !diff || tool.error ? tool.result : undefined;
}

/**
 * The text of a tool's details as Details draws it, line by line (the search
 * reads it while the row is folded; keep the two in step).
 */
export function toolDetailsText(tool: ToolItem): string {
  const parts = detailsParts(tool);
  const lines: string[] = [];
  if (parts.command) lines.push(`$ ${parts.command}`);
  lines.push(...diffText(parts.diff));
  const output = outputText(tool, parts);
  if (output) lines.push(output);
  if (hasNoDetails(tool, parts)) lines.push(tool.summary || 'No details');
  return lines.join('\n');
}

/** The lines an edit changed, as many as are kept, and how many more there are. */
function diffBlock(diff: DetailsParts['diff']) {
  if (!diff || !diff.lines.length) return null;
  return (
    <div className="chat-diff">
      {diff.lines.map((line, i) => (
        <div key={i} className={'chat-mono ' + (line.sign === '+' ? 'chat-added' : 'chat-removed')}>
          {line.sign} {line.text}
        </div>
      ))}
      {diff.more ? <div className="chat-mono chat-faint">{diff.more} more lines</div> : null}
    </div>
  );
}

/** What outputText says, as drawn. */
function outputBlock(tool: ToolItem, { kind, diff }: DetailsParts) {
  if (kind === 'read' && !tool.error && tool.lines) {
    return (
      <div className="chat-faint">
        Read {tool.lines} {tool.lines === 1 ? 'line' : 'lines'}
      </div>
    );
  }
  return tool.result && (!diff || tool.error) ? <pre className={'chat-mono chat-output' + (tool.error ? ' chat-error' : '')}>{tool.result}</pre> : null;
}

/** What a tool did, under its row: the command and its output, the lines an edit changed, the lines read, screenshots. */
function Details({ tool, sessionId }: Readonly<{ tool: ToolItem; sessionId: string | null }>) {
  const file = toolFilePath(tool.name, tool.input);
  const parts = detailsParts(tool);
  const { images } = tool;
  return (
    <div className="chat-tool-details" data-find-content={tool.id}>
      {parts.command ? <div className="chat-mono chat-command-line">$ {parts.command}</div> : null}
      {diffBlock(parts.diff)}
      {outputBlock(tool, parts)}
      {images?.map((_, index) => (
        <ResultImage key={index} images={images} index={index} />
      ))}
      {hasNoDetails(tool, parts) ? <div className="chat-faint">{tool.summary || 'No details'}</div> : null}
      {file && sessionId && !isFolderPath(file) ? (
        <button
          type="button"
          className="chat-link"
          onClick={(event) => {
            void openFileRef(sessionId, file, { x: event.clientX, y: event.clientY });
          }}
        >
          Open {file.split('/').pop()}
        </button>
      ) : null}
    </div>
  );
}

/** One tool call: a coloured bullet, the tool's name and what it worked on, a chevron (a spinner while it runs). */
export function ToolRow({ tool, running, sessionId, inset }: Readonly<{ tool: ToolItem; running?: boolean | undefined; sessionId: string | null; inset?: boolean }>) {
  const [open, toggle] = useFold(tool.id);
  const kind = toolKind(tool.name);
  return (
    <div className={'chat-tool' + (inset ? ' chat-inset' : '')} {...foldAttributes(tool.id, open)}>
      <button type="button" className={'chat-tool-row chat-kind-' + (tool.error ? 'error' : kind)} data-find-head={tool.id} aria-expanded={open} aria-busy={!!running} aria-label={`${toolName(tool.name)} ${tool.summary}${running ? ', running' : ''}${tool.error ? ', failed' : ''}`} onClick={toggle}>
        <span className="chat-bullet" />
        <span className="chat-tool-name">{toolName(tool.name)}</span>
        <span className="chat-tool-summary">{tool.summary}</span>
        {running ? (
          <span className="chat-spinner" role="progressbar" aria-label="Running" />
        ) : (
          <span className="chat-chevron" aria-hidden>
            {open ? '▾' : '▸'}
          </span>
        )}
      </button>
      {open ? <Details tool={tool} sessionId={sessionId} /> : null}
    </div>
  );
}

/** The assistant's thinking: one faint line, the text under it when opened. */
export function ThinkingRow({ id, text, inset }: Readonly<{ id?: string; text: string; inset?: boolean }>) {
  const [open, toggle] = useFold(id);
  return (
    <div className={'chat-thinking' + (inset ? ' chat-inset' : '')} {...foldAttributes(id, open)}>
      <button type="button" className="chat-thinking-head" data-find-head={id} aria-expanded={open} onClick={toggle}>
        <span className="chat-chevron" aria-hidden>
          {open ? '▾' : '▸'}
        </span>
        Thinking
      </button>
      {open ? (
        <div className="chat-thinking-text" data-find-content={id}>
          {text}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Tool calls in a row as one card: "Read 2 files, ran 1 command, edited 1 file".
 * Folded, except while it is the group running now and the session works or waits.
 */
export function ToolGroup({
  id,
  items,
  summary,
  running,
  active,
  busy,
  sessionId,
}: Readonly<{
  /** The row's id: the search opens the group by it. */
  id?: string;
  items: ChatItem[];
  summary: string;
  /** Its last tool has no result yet. */
  running: boolean;
  /** The session is working or waiting: a running group opens by itself. */
  active: boolean;
  /** The session is working: the running tool spins. */
  busy: boolean;
  sessionId: string | null;
}>) {
  const [open, toggle] = useFold(id, running && active);
  const last = items.length - 1;
  return (
    <div className="chat-group" {...foldAttributes(id, open)}>
      <button type="button" className="chat-group-head" aria-expanded={open} onClick={toggle}>
        <span className="chat-chevron" aria-hidden>
          {open ? '▾' : '▸'}
        </span>
        <span className="chat-group-summary">{summary}</span>
        {running && busy && !open ? <span className="chat-spinner" role="progressbar" aria-label="Running" /> : null}
      </button>
      {open
        ? items.map((item, index) => (
            <div key={item.id} className="chat-group-item">
              {item.kind === 'tool' ? <ToolRow tool={item} running={running && busy && index === last} sessionId={sessionId} inset /> : null}
              {item.kind === 'thinking' ? <ThinkingRow id={item.id} text={item.text} inset /> : null}
            </div>
          ))
        : null}
    </div>
  );
}
