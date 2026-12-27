// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log of a job: numbered lines with their colours, the sections GitLab's runner marks as lines that fold, the
// words searched for marked, and, while the job runs, the end of the log kept in view.
import { useEffect, useMemo, useRef } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { parseLog } from './ansi';
import type { LogLine, Span, Style } from './ansi';

const LINES_SHOWN = 4000;

const cssOf = (style: Style): CSSProperties => ({
  color: style.color,
  backgroundColor: style.background,
  fontWeight: style.bold ? 700 : undefined,
  opacity: style.dim ? 0.7 : undefined,
  fontStyle: style.italic ? 'italic' : undefined,
  textDecoration: style.underline ? 'underline' : undefined,
});

/** The words searched for, marked in a piece of a line. */
function Marked({ text, needle }: Readonly<{ text: string; needle: string }>): ReactElement {
  if (!needle) return <>{text}</>;
  const parts: ReactElement[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, from)) {
    if (at > from) parts.push(<span key={`t${at}`}>{text.slice(from, at)}</span>);
    parts.push(
      <mark key={`m${at}`} className="act-hit">
        {text.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
  }
  if (from < text.length) parts.push(<span key="rest">{text.slice(from)}</span>);
  return <>{parts}</>;
}

function Spans({ spans, needle }: Readonly<{ spans: Span[]; needle: string }>): ReactElement {
  return (
    <>
      {spans.map((span, i) => (
        <span key={i} style={cssOf(span.style)}>
          <Marked text={span.text} needle={needle} />
        </span>
      ))}
    </>
  );
}

/** Whether a section is open: what its mark says, turned over by the user, and open when it holds a word searched for. */
function isOpen(lines: LogLine[], index: number, toggled: ReadonlySet<number>, holding: ReadonlySet<number>): boolean {
  const header = lines[index]?.header;
  return holding.has(index) || !header?.collapsed !== toggled.has(index);
}

/** The lines to draw: the ones no closed section hides. */
export function visibleLines(lines: LogLine[], toggled: ReadonlySet<number>, needle: string): { shown: LogLine[]; holding: ReadonlySet<number> } {
  const holding = new Set<number>(lines.filter((line) => needle !== '' && line.text.toLowerCase().includes(needle)).flatMap((line) => line.inside));
  const shown = lines.filter((line) => line.inside.every((index) => isOpen(lines, index, toggled, holding)));
  return { shown, holding };
}

function PlainLine({ line, needle }: Readonly<{ line: LogLine; needle: string }>): ReactElement {
  return (
    <div className={`act-log-line${line.inside.length ? ' act-log--in-group' : ''}`}>
      <span className="act-log-num">{line.n}</span>
      <span className="act-log-text">
        <Spans spans={line.spans} needle={needle} />
      </span>
    </div>
  );
}

/** The line that opens and folds a section. */
function SectionLine({ line, needle, open, onToggle }: Readonly<{ line: LogLine; needle: string; open: boolean; onToggle: (index: number) => void }>): ReactElement {
  const index = line.n - 1;
  return (
    <div
      className={`act-log-line act-log--group${open ? ' is-open' : ''}`}
      data-act="log-section"
      data-line={index}
      role="button"
      tabIndex={0}
      aria-expanded={open}
      onClick={() => onToggle(index)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle(index);
        }
      }}
    >
      <span className="act-log-num">{line.n}</span>
      <span className="act-log-text">
        {open ? '▾' : '▸'} <Spans spans={line.spans} needle={needle} />
      </span>
    </div>
  );
}

export interface LogViewProps {
  text: string;
  /** Whether the end of the log is kept in view as it grows. */
  follow: boolean;
  search: string;
  toggled: ReadonlySet<number>;
  onToggle: (index: number) => void;
  onScrolledUp: () => void;
  truncated: boolean;
}

export function LogView({ text, follow, search, toggled, onToggle, onScrolledUp, truncated }: Readonly<LogViewProps>): ReactElement {
  const lines = useMemo(() => parseLog(text), [text]);
  const needle = search.toLowerCase();
  const { shown, holding } = useMemo(() => visibleLines(lines, toggled, needle), [lines, toggled, needle]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (follow && el) el.scrollTop = el.scrollHeight;
  }, [follow, shown.length, text]);
  const start = Math.max(0, shown.length - LINES_SHOWN);
  const onScroll = (): void => {
    const el = box.current;
    if (follow && el && el.scrollHeight - el.scrollTop - el.clientHeight > 80) onScrolledUp();
  };
  return (
    <div className="act-log" ref={box} onScroll={onScroll} data-log="">
      {truncated ? <div className="act-log-note">Only the end of the log is shown. Download the log for all of it.</div> : null}
      {start > 0 ? <div className="act-log-note">The first {start.toLocaleString('en-US')} lines are left out. Download the log for all of it.</div> : null}
      {shown.slice(start).map((line) => (line.header ? <SectionLine key={line.n} line={line} needle={needle} open={isOpen(lines, line.n - 1, toggled, holding)} onToggle={onToggle} /> : <PlainLine key={line.n} line={line} needle={needle} />))}
    </div>
  );
}
