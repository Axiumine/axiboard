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
  getSession(): { sessionId: string };
  openFile(sessionId: string, filePath: string, choice: FileTarget): unknown;
  // eslint-disable-next-line sonarjs/no-redundant-optional -- exactOptionalPropertyTypes: the provider and the handler pass on the one they were given, or none
  chooseFile?: ((event: LinkEvent, choices: FileTarget[], open: (choice: FileTarget) => unknown) => unknown) | undefined;
};
type LinkOptions = LinkCallbacks & {
  /** Anything that tells one resolution context from another (the folder it is resolved in). */
  getContext?: () => unknown;
  resolve(references: string[]): Promise<(FileTarget | null | undefined)[] | null | undefined> | (FileTarget | null | undefined)[] | null | undefined;
  showTooltip?: (event: LinkEvent, text: string) => void;
  hideTooltip?: () => void;
};
type LinkHandlerOptions = Omit<LinkOptions, 'showTooltip' | 'hideTooltip'> & {
  openExternal(url: string): unknown;
  showTooltip(event: LinkEvent, text: string): void;
  hideTooltip(): void;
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

function looksLikeFile(value: unknown): boolean {
  if (typeof value !== 'string' || !value || value.length > 4096) return false;
  if (/^(?:\/(?![/\\])|~[/\\]|[a-z]:[/\\]|(?:file|vscode|vscode-insiders|cursor|windsurf):\/\/)/i.test(value)) return true;
  // Recognize path-shaped relative tokens, not arbitrary prose or URLs.
  // Existence is checked only for the hovered logical line by the main process.
  if (/^[~\/\\-]/.test(value) || /[=@]/.test(value) || /^[a-z][a-z\d+.-]*:(?!\d+(?::\d+)?$)/i.test(value)) return false;
  return /[/\\]|\.[\p{L}\p{N}_-]+(?::\d+(?::\d+)?|#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)?$|:\d+(?::\d+)?$/iu.test(value) || /^(?:README|LICENSE|Makefile|Dockerfile)$/i.test(value);
}

function findFileReferences(text: string): FileReference[] {
  const references: FileReference[] = [];
  const occupied: [number, number][] = [];
  const add = (value: string, start: number, quoted = false) => {
    if (!quoted) {
      const leading = value.match(/^[([{*]+/)?.[0].length || 0;
      value = value.slice(leading);
      start += leading;
      value = value.replace(/[.,;:!?*]+$/, '');
      const brackets: [open: string, close: string][] = [
        ['(', ')'],
        ['[', ']'],
        ['{', '}'],
      ];
      for (const [open, close] of brackets) {
        while (value.endsWith(close) && value.split(close).length > value.split(open).length) value = value.slice(0, -1);
      }
    }
    if (looksLikeFile(value)) references.push({ reference: value, start, end: start + value.length });
  };
  // Preserve a Markdown target containing spaces and avoid treating its
  // label as a second path. Codex usually renders just the target's path.
  const markdown = /\[[^\]\r\n]*]\((<[^>\r\n]+>|[^)\r\n]+)\)/g;
  for (const match of text.matchAll(markdown)) {
    const target = match.slice(1, 2).join('');
    const start = match.index + match[0].indexOf('](') + 2;
    occupied.push([match.index, match.index + match[0].length]);
    add(target.startsWith('<') ? target.slice(1, -1) : target, start + (target.startsWith('<') ? 1 : 0), true);
  }
  const tokens = /(?<![\p{L}\p{N}])(?:"([^"\r\n]+)"|'([^'\r\n]+)'|`([^`\r\n]+)`|<([^<>\r\n]+)>)|[^\s"'`<>]+/gu;
  for (const match of text.matchAll(tokens)) {
    if (occupied.some(([start, end]) => match.index < end && match.index + match[0].length > start)) continue;
    const quoted = match.slice(1).find((value) => value !== undefined);
    add(quoted ?? match[0], match.index + (quoted !== undefined ? 1 : 0), quoted !== undefined);
  }
  return references.sort((a, b) => a.start - b.start).slice(0, 32);
}

function logicalLine(terminal: XtermTerminal, y: number): LogicalLine | null {
  const buffer = terminal.buffer.active;
  let first = y - 1;
  if (!buffer.getLine(first)) return null;
  while (first > 0 && y - first <= 16 && buffer.getLine(first)?.isWrapped) first--;
  const positions: CellRange[] = [];
  let text = '';
  const cell = buffer.getNullCell();
  for (let row = first; row < buffer.length && row < first + 32 && text.length < 8192; row++) {
    const line = buffer.getLine(row);
    if (!line || (row > first && !line.isWrapped)) break;
    const next = buffer.getLine(row + 1);
    for (let x = 0; x < line.length; x++) {
      line.getCell(x, cell);
      const width = cell.getWidth();
      if (!width) continue;
      const chars = cell.getChars();
      // A wide character can wrap early, leaving a padding cell behind.
      if (!chars && x === line.length - 1 && next?.isWrapped && next.getCell(0)?.getWidth() === 2) continue;
      const value = chars || ' ';
      const position = { start: { x: x + 1, y: row + 1 }, end: { x: x + width, y: row + 1 } };
      for (let i = 0; i < value.length; i++) positions.push(position);
      text += value;
    }
  }
  return { text, positions, first, cols: terminal.cols, buffer };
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

function createFileLinkProvider(terminal: XtermTerminal, { getSession, getContext = () => null, resolve, openFile, chooseFile, showTooltip = () => {}, hideTooltip = () => {} }: LinkOptions) {
  const cache: LineCache = new Map();
  let disposed = false;
  const actions: LinkActions = { open: (target, event) => openTarget(target, event, { getSession, openFile, chooseFile }), showTooltip, hideTooltip };
  return {
    dispose() {
      disposed = true;
      cache.clear();
      hideTooltip();
    },
    async provideLinks(y: number, callback: (links: ProvidedLink[]) => void) {
      if (disposed) {
        callback([]);
        return;
      }
      const context = logicalLine(terminal, y);
      if (!context || disposed) {
        callback([]);
        return;
      }
      const matches = referencesAt(context, y);
      const resolutionContext = JSON.stringify(getContext());
      const references = matches.map((match) => match.reference);
      const key = JSON.stringify([resolutionContext, references]);
      const targets = await lineTargets(cache, key, references, resolve);
      if (disposed || JSON.stringify(getContext()) !== resolutionContext) {
        callback([]);
        return;
      }
      const current = logicalLine(terminal, y);
      if (disposed || !current || current.text !== context.text || current.first !== context.first || current.cols !== context.cols || current.buffer !== context.buffer) {
        callback([]);
        return;
      }
      callback(lineLinks(matches, targets, actions));
    },
  };
}

function formatTarget(target: FileTarget): string {
  if (target.choices?.length) return target.choices.map((choice) => `${choice.label}: ${formatTarget(choice)}`).join('\n');
  return String(target.filePath) + (target.line ? `:${target.line}${target.column ? ':' + target.column : ''}` : '');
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
      if (disposed) return;
      // Use the same target that was shown on hover, including its location.
      let targetPromise: Promise<FileTarget | null>;
      if (hovered?.uri === uri) targetPromise = hovered.promise;
      else targetPromise = targetFor(uri);
      leave();
      const target = await targetPromise;
      if (disposed || !target) return;
      if (target.url) await openExternal(target.url);
      else await openTarget(target, _event, { getSession, openFile, chooseFile });
    },
    async hover(event: LinkEvent, uri: string) {
      leave();
      if (disposed) return;
      const version = generation;
      const promise = targetFor(uri);
      hovered = { uri, promise };
      const target = await promise;
      if (disposed || version !== generation) return;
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
