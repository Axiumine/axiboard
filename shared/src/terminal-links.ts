// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Terminal links that do not arrive as OSC 8 hyperlinks (notably Codex file
// references). Work on xterm's buffer cells; never rewrite the PTY stream.
// The few members of xterm.js's objects this file reads (no dependency on its types).
type XtermCell = { getWidth(): number; getChars(): string };
type XtermLine = { isWrapped: boolean; length: number; getCell(x: number, cell?: XtermCell): XtermCell | undefined };
type XtermBuffer = { length: number; getLine(y: number): XtermLine | undefined; getNullCell(): XtermCell };
type XtermTerminal = { buffer: { active: XtermBuffer }; cols: number };

type CellPosition = { x: number; y: number };
type CellRange = { start: CellPosition; end: CellPosition };
/** A file-looking token of a line of text: where it starts and ends (end exclusive). */
type FileReference = { reference: string; start: number; end: number };
/** A logical line (wrapped rows joined): its text and, for each character, the cells it occupies. */
type LogicalLine = { text: string; positions: CellRange[]; first: number; cols: number; buffer: XtermBuffer };

/** What the main process resolves a reference to; `choices` when several files fit, `url` for a web link. */
type FileTarget = {
  filePath?: string;
  line?: number;
  column?: number;
  label?: string;
  choices?: FileTarget[];
  url?: string;
};
/** The mouse event: only where it happened is read. */
type LinkEvent = { clientX: number; clientY: number };

type LinkCallbacks = {
  getSession: () => { sessionId: string };
  openFile: (sessionId: string, filePath: string, choice: FileTarget) => unknown;
  chooseFile?: ((event: LinkEvent, choices: FileTarget[], open: (choice: FileTarget) => unknown) => unknown) | undefined;
};
type LinkOptions = LinkCallbacks & {
  /** Anything that tells one resolution context from another (the folder it is resolved in). */
  getContext?: () => unknown;
  resolve: (references: string[]) => Promise<(FileTarget | null | undefined)[] | null | undefined> | (FileTarget | null | undefined)[] | null | undefined;
  showTooltip?: (event: LinkEvent, text: string) => void;
  hideTooltip?: () => void;
};
type LinkHandlerOptions = Omit<LinkOptions, 'showTooltip' | 'hideTooltip'> & {
  openExternal: (url: string) => unknown;
  showTooltip: (event: LinkEvent, text: string) => void;
  hideTooltip: () => void;
};

/** The few members of a DOM element the tooltip uses. */
type TooltipElement = {
  className: string;
  textContent: string | null;
  style: { left: string; top: string };
  setAttribute(name: string, value: string): void;
  remove(): void;
  getBoundingClientRect(): { width: number; height: number };
};
type TooltipContainer<E extends TooltipElement = TooltipElement> = {
  isConnected: boolean;
  ownerDocument: {
    /** A container on screen is in a window; a document without one shows no tooltip. */
    defaultView: { innerWidth: number; innerHeight: number } | null;
    createElement(tag: string): E;
  };
  querySelector(selector: string): { appendChild(element: E): unknown } | null;
  appendChild(element: E): unknown;
};

// How a path-shaped token looks: a separator, an extension or a line number; an extension and the line, or the lines,
// it points at ("#L12", "#L12-L30C3"); or one of the names that are files with none of these.
const PATH_SHAPES: readonly RegExp[] = [/[/\\]|\.[\p{L}\p{N}_-]+$|:\d+$/iu, /\.[\p{L}\p{N}_-]+#L(?:\d+|\d+C\d+)$/iu, /\.[\p{L}\p{N}_-]+#L(?:\d+|\d+C\d+)-L?(?:\d+|\d+C\d+)$/iu, /^(?:README|LICENSE|Makefile|Dockerfile)$/i];

function looksLikeFile(value: unknown): boolean {
  if (typeof value !== 'string' || !value || value.length > 4096) return false;
  if (/^(?:\/(?![/\\])|~[/\\]|[a-z]:[/\\]|(?:file|vscode|vscode-insiders|cursor|windsurf):\/\/)/i.test(value)) return true;
  // Recognize path-shaped relative tokens, not arbitrary prose or URLs.
  // Existence is checked only for the hovered logical line by the main process.
  if (/^[~/\\-]/.test(value) || /[=@]/.test(value) || /^[a-z][a-z\d+.-]*:(?!(?:\d+|\d+:\d+)$)/i.test(value)) return false;
  return PATH_SHAPES.some((shape) => shape.test(value));
}

// The punctuation a sentence may put after a path.
const SENTENCE_END = new Set('.,;:!?*');
const BRACKETS: readonly [open: string, close: string][] = [
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
];

/** A token that is not quoted, without the punctuation and the brackets around it, and where it then starts. */
function unwrapped(token: string, start: number): { value: string; start: number } {
  const leading = /^[([{*]+/.exec(token)?.[0].length || 0;
  let value = token.slice(leading);
  // Looked at from the end, so that the time it takes grows with the token's length only.
  let end = value.length;
  while (SENTENCE_END.has(value.charAt(end - 1))) end--;
  value = value.slice(0, end);
  for (const [open, close] of BRACKETS) {
    while (value.endsWith(close) && value.split(close).length > value.split(open).length) value = value.slice(0, -1);
  }
  return { value, start: start + leading };
}

/** A Markdown link of a text: from its "[" to past its ")", and its target, which starts at `start`. */
type MarkdownLink = { index: number; end: number; start: number; target: string };

/** The first place from `from` on where `stops` matches, or the text's end. Asked in order, it reads the text once. */
function nextStop(text: string, stops: RegExp): (from: number) => number {
  let found = -1;
  return (from) => {
    if (found < from) {
      stops.lastIndex = from;
      found = stops.exec(text)?.index ?? text.length;
    }
    return found;
  };
}

/** For the "]" at `close`: the index past the ")" of the link's "(target)", or -1. A target is "<…>", or holds no ")". */
function targetReader(text: string): (close: number) => number {
  const angle = nextStop(text, /[>\r\n]/g);
  const paren = nextStop(text, /[)\r\n]/g);
  return (close) => {
    if (text[close + 1] !== '(') return -1;
    const start = close + 2;
    if (text[start] === '<') {
      const stop = angle(start + 1);
      if (stop > start + 1 && text[stop] === '>' && text[stop + 1] === ')') return stop + 2;
    }
    const stop = paren(start);
    return stop > start && text[stop] === ')' ? stop + 1 : -1;
  };
}

/**
 * The [label](target) links of a text, each on one line. Read by its brackets: a pattern that looks for a link from
 * every "[" takes quadratic time.
 */
function markdownLinks(text: string): MarkdownLink[] {
  const links: MarkdownLink[] = [];
  const targetEnd = targetReader(text);
  let open = -1;
  let done = 0;
  for (const { 0: mark, index } of text.matchAll(/[[\]\r\n]/g)) {
    if (index < done) continue;
    if (mark === '[') {
      if (open < 0) open = index;
      continue;
    }
    const end = mark === ']' && open >= 0 ? targetEnd(index) : -1;
    if (end >= 0) {
      links.push({ index: open, end, start: index + 2, target: text.slice(index + 2, end - 1) });
      done = end;
    }
    open = -1;
  }
  return links;
}

/** A token of a text: what is between quotes or "<" and ">", or a run with no blank and no quote. */
type Token = { index: number; length: number; value: string; quoted: boolean };

// Where a token may start: a quote or "<", which the group holds, or a run of other characters.
const TOKEN_START = /(["'`<])|[^\s"'`<>]+/gu;
// What a quote or "<" opens, read at its place (sticky).
const QUOTED = /(?<![\p{L}\p{N}])(?:"([^"\r\n]+)"|'([^'\r\n]+)'|`([^`\r\n]+)`|<([^<>\r\n]+)>)/uy;

function tokensOf(text: string): Token[] {
  const tokens: Token[] = [];
  let done = 0;
  for (const found of text.matchAll(TOKEN_START)) {
    const { index } = found;
    if (index < done) continue;
    QUOTED.lastIndex = index;
    const quoted = QUOTED.exec(text);
    if (quoted) {
      done = QUOTED.lastIndex;
      // One of the four groups holds what is inside; the others are empty.
      tokens.push({ index, length: quoted[0].length, value: quoted.slice(1).join(''), quoted: true });
    } else if (!found[1]) tokens.push({ index, length: found[0].length, value: found[0], quoted: false });
  }
  return tokens;
}

function findFileReferences(text: string): FileReference[] {
  const references: FileReference[] = [];
  const occupied: [number, number][] = [];
  const add = (token: string, at: number, quoted: boolean) => {
    const { value, start } = quoted ? { value: token, start: at } : unwrapped(token, at);
    if (looksLikeFile(value)) references.push({ reference: value, start, end: start + value.length });
  };
  // Preserve a Markdown target containing spaces and avoid treating its
  // label as a second path. Codex usually renders just the target's path.
  for (const { index, end, start, target } of markdownLinks(text)) {
    occupied.push([index, end]);
    const angled = target.startsWith('<');
    add(angled ? target.slice(1, -1) : target, start + (angled ? 1 : 0), true);
  }
  for (const { index, length, value, quoted } of tokensOf(text)) {
    if (occupied.some(([start, end]) => index < end && index + length > start)) continue;
    add(value, index + (quoted ? 1 : 0), quoted);
  }
  references.sort((a, b) => a.start - b.start);
  return references.slice(0, 32);
}

/** The row where the logical line of row `y` (from 1) starts, looked for no more than 16 rows up. */
function firstRow(buffer: XtermBuffer, y: number): number {
  let first = y - 1;
  while (first > 0 && y - first <= 16 && buffer.getLine(first)?.isWrapped) first--;
  return first;
}

/** A wide character can wrap early, leaving a padding cell behind, at the end of its row. */
function isPadding(chars: string, x: number, line: XtermLine, next: XtermLine | undefined): boolean {
  return !chars && x === line.length - 1 && !!next?.isWrapped && next.getCell(0)?.getWidth() === 2;
}

/** The text of a logical line as it is read, the cells of each of its characters, and the cell it is read through. */
type LineText = { text: string; positions: CellRange[]; cell: XtermCell };

/** Adds the characters of row `row` (from 0); `next` is the row below. */
function readRow(read: LineText, line: XtermLine, next: XtermLine | undefined, row: number): void {
  for (let x = 0; x < line.length; x++) {
    line.getCell(x, read.cell);
    const width = read.cell.getWidth();
    if (!width) continue;
    const chars = read.cell.getChars();
    if (isPadding(chars, x, line, next)) continue;
    const value = chars || ' ';
    const position = { start: { x: x + 1, y: row + 1 }, end: { x: x + width, y: row + 1 } };
    for (let i = 0; i < value.length; i++) read.positions.push(position);
    read.text += value;
  }
}

function logicalLine(terminal: XtermTerminal, y: number): LogicalLine | null {
  const buffer = terminal.buffer.active;
  if (!buffer.getLine(y - 1)) return null;
  const first = firstRow(buffer, y);
  const read: LineText = { text: '', positions: [], cell: buffer.getNullCell() };
  for (let row = first; row < buffer.length && row < first + 32 && read.text.length < 8192; row++) {
    const line = buffer.getLine(row);
    if (!line || (row > first && !line.isWrapped)) break;
    readRow(read, line, buffer.getLine(row + 1), row);
  }
  return { text: read.text, positions: read.positions, first, cols: terminal.cols, buffer };
}

function openTarget(target: FileTarget, event: LinkEvent, { getSession, openFile, chooseFile }: LinkCallbacks) {
  const open = (choice: FileTarget) => (choice.filePath ? openFile(getSession().sessionId, choice.filePath, choice) : undefined);
  if (target.choices?.length) return chooseFile?.(event, target.choices, open);
  if (target.filePath) return open(target);
}

type ResolvedTargets = Promise<(FileTarget | null | undefined)[] | null | undefined>;
type LineCache = Map<string, { promise: ResolvedTargets; until: number }>;
type ProvidedLink = { text: string; range: CellRange; activate(event: LinkEvent): unknown; hover(event: LinkEvent): unknown; leave(): void; dispose(): void };
type LinkActions = { open: (target: FileTarget, event: LinkEvent) => unknown; showTooltip: (event: LinkEvent, text: string) => void; hideTooltip: () => void };

/** What a line's references lead to, kept 1.5 seconds and for 128 lines at most: a hover asks again and again. */
function lineTargets(cache: LineCache, key: string, references: string[], resolve: LinkOptions['resolve']): ResolvedTargets {
  let cached = cache.get(key);
  if (!cached || cached.until < Date.now()) {
    let promise: ResolvedTargets;
    if (references.length)
      promise = Promise.resolve()
        .then(() => resolve(references))
        .catch(() => []);
    else promise = Promise.resolve([]);
    cached = { promise, until: Date.now() + 1500 };
    cache.set(key, cached);
    for (const oldest of [...cache.keys()].slice(0, -128)) cache.delete(oldest);
  }
  return cached.promise;
}

/** A file reference of a logical line, with the cells it spans. */
type LineReference = { reference: string; range: CellRange };

/** The references of a line that reach row `y`. */
function referencesAt({ text, positions }: LogicalLine, y: number): LineReference[] {
  // Every character of the text has its cells: a slice of one reads them without saying there may be none.
  return findFileReferences(text)
    .flatMap(({ reference, start, end }) => positions.slice(start, start + 1).flatMap((first) => positions.slice(end - 1, end).map((last) => ({ reference, range: { start: first.start, end: last.end } }))))
    .filter(({ range }) => range.start.y <= y && range.end.y >= y);
}

/** A link for each reference of a line that the computer has a file for. */
function lineLinks(matches: LineReference[], targets: Awaited<ResolvedTargets>, { open, showTooltip, hideTooltip }: LinkActions): ProvidedLink[] {
  return matches.flatMap((match, index) => {
    const target = targets?.[index];
    if (!target?.filePath && !target?.choices?.length) return [];
    return [
      {
        text: match.reference,
        range: match.range,
        activate: (event: LinkEvent) => {
          hideTooltip();
          return open(target, event);
        },
        hover: (event: LinkEvent) => showTooltip(event, formatTarget(target)),
        leave: hideTooltip,
        dispose: hideTooltip,
      },
    ];
  });
}

/** Whether the line is still the one that was read: the terminal may have written or been resized meanwhile. */
function isSameLine(read: LogicalLine, current: LogicalLine | null): boolean {
  return !!current && current.text === read.text && current.first === read.first && current.cols === read.cols && current.buffer === read.buffer;
}

function createFileLinkProvider(terminal: XtermTerminal, { getSession, getContext = () => null, resolve, openFile, chooseFile, showTooltip = () => {}, hideTooltip = () => {} }: LinkOptions) {
  const cache: LineCache = new Map();
  let disposed = false;
  // Asked through a function: it may be disposed while an answer is awaited.
  const isDisposed = (): boolean => disposed;
  const actions: LinkActions = { open: (target, event) => openTarget(target, event, { getSession, openFile, chooseFile }), showTooltip, hideTooltip };
  return {
    dispose() {
      disposed = true;
      cache.clear();
      hideTooltip();
    },
    async provideLinks(y: number, callback: (links: ProvidedLink[]) => void) {
      const context = isDisposed() ? null : logicalLine(terminal, y);
      if (!context || isDisposed()) {
        callback([]);
        return;
      }
      const matches = referencesAt(context, y);
      const resolutionContext = JSON.stringify(getContext());
      const references = matches.map((match) => match.reference);
      const key = JSON.stringify([resolutionContext, references]);
      const targets = await lineTargets(cache, key, references, resolve);
      const still = !isDisposed() && JSON.stringify(getContext()) === resolutionContext && isSameLine(context, logicalLine(terminal, y));
      callback(still ? lineLinks(matches, targets, actions) : []);
    },
  };
}

/** ":12" or ":12:5", for a target that names a line. */
function lineSuffix({ line, column }: FileTarget): string {
  if (!line) return '';
  return column ? `:${line}:${column}` : `:${line}`;
}

function formatTarget(target: FileTarget): string {
  if (target.choices?.length) return target.choices.map((choice) => `${choice.label}: ${formatTarget(choice)}`).join('\n');
  return String(target.filePath) + lineSuffix(target);
}

type UriCache = Map<string, { until: number; promise: Promise<FileTarget | null> }>;

/** What a handler's link leads to, kept 1.5 seconds and for 64 links at most: the hover's answer is the click's. */
function uriTarget(cache: UriCache, uri: string, getContext: () => unknown, resolve: LinkOptions['resolve']): Promise<FileTarget | null> {
  if (/^https?:\/\//i.test(uri)) return Promise.resolve({ url: uri });
  if (!looksLikeFile(uri)) return Promise.resolve(null);
  const key = JSON.stringify([uri, getContext()]);
  let cached = cache.get(key);
  if (!cached || cached.until < Date.now()) {
    cached = {
      until: Date.now() + 1500,
      promise: Promise.resolve()
        .then(() => resolve([uri]))
        .then((targets) => targets?.[0] || null)
        .catch(() => null),
    };
    cache.set(key, cached);
    for (const oldest of [...cache.keys()].slice(0, -64)) cache.delete(oldest);
  }
  return cached.promise;
}

function createLinkHandler({ getSession, getContext = () => null, resolve, openFile, chooseFile, openExternal, showTooltip, hideTooltip }: LinkHandlerOptions) {
  let generation = 0;
  let disposed = false;
  const isDisposed = (): boolean => disposed;
  let hovered: { uri: string; promise: Promise<FileTarget | null> } | null = null;
  const cache: UriCache = new Map();
  const targetFor = (uri: string) => uriTarget(cache, uri, getContext, resolve);
  const leave = () => {
    generation++;
    hovered = null;
    hideTooltip();
  };
  return {
    async activate(_event: LinkEvent, uri: string) {
      if (isDisposed()) return;
      // Use the same target that was shown on hover, including its location.
      let targetPromise: Promise<FileTarget | null>;
      if (hovered?.uri === uri) targetPromise = hovered.promise;
      else targetPromise = targetFor(uri);
      leave();
      const target = await targetPromise;
      if (isDisposed() || !target) return;
      if (target.url) await openExternal(target.url);
      else await openTarget(target, _event, { getSession, openFile, chooseFile });
    },
    async hover(event: LinkEvent, uri: string) {
      leave();
      if (isDisposed()) return;
      const version = generation;
      const promise = targetFor(uri);
      hovered = { uri, promise };
      const target = await promise;
      if (isDisposed() || version !== generation) return;
      if (target) showTooltip(event, target.url || formatTarget(target));
      else if (looksLikeFile(uri)) showTooltip(event, `File unavailable: ${uri}`);
    },
    leave,
    dispose() {
      disposed = true;
      leave();
      cache.clear();
    },
  };
}

function createTooltip<E extends TooltipElement>(container: TooltipContainer<E>) {
  const doc = container.ownerDocument;
  const view = doc.defaultView;
  let element: E | null = null;
  let disposed = false;
  const hide = () => {
    element?.remove();
    element = null;
  };
  return {
    show(event: LinkEvent, text: string) {
      hide();
      if (disposed || !container.isConnected || !view) return;
      element = doc.createElement('div');
      element.className = 'xterm-hover terminal-link-tooltip';
      element.setAttribute('role', 'tooltip');
      element.textContent = text;
      element.style.left = '0px';
      element.style.top = '0px';
      (container.querySelector('.xterm') || container).appendChild(element);
      const rect = element.getBoundingClientRect();
      const x = Math.max(8, Math.min(event.clientX + 12, view.innerWidth - rect.width - 8));
      let y = event.clientY + 20;
      if (y + rect.height > view.innerHeight - 8) y = event.clientY - rect.height - 12;
      element.style.left = `${x}px`;
      element.style.top = `${Math.max(8, y)}px`;
    },
    hide,
    dispose() {
      disposed = true;
      hide();
    },
  };
}

export type { XtermCell, XtermLine, XtermBuffer, XtermTerminal, CellPosition, CellRange, FileReference, LogicalLine, FileTarget, LinkEvent, LinkCallbacks, LinkOptions, LinkHandlerOptions, TooltipElement, TooltipContainer };

export { findFileReferences, logicalLine, createFileLinkProvider, createLinkHandler, createTooltip, formatTarget };
