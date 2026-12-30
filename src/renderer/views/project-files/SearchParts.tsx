// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The results of the Search view of the project Files tab as React (were strings put in with
// innerHTML): the rows by file with their matches, and the "Show more" button. search.tsx keeps
// the state (the SearchState of a root, the run, the replace calls) and draws these into the
// results element of the view with mountIsland. The query form (SearchForm) is React too; its
// values are escaped (the legacy template broke the attribute on a quote: golden
// search-render-form-linux, fixed).
import type { KeyboardEvent, MouseEvent } from 'react';
import { Html } from './HtmlNodes';

/** A match line: a little before, the match (marked, or struck through with its replacement), the rest. */
export interface MatchLine {
  before: string;
  text: string;
  after: string;
  replacement: string | null;
}

interface RowBase {
  dataKey: string;
  title: string;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onClick: (event: MouseEvent<HTMLElement>) => void;
}
export interface SearchFileRow extends RowBase {
  kind: 'file';
  collapsed: boolean;
  chevron: string;
  icon: string;
  name: string;
  dir: string;
  /** The "Replace All in File" button's icon, when Replace is showing. */
  replaceIcon: string | null;
  dismissIcon: string;
  count: number;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
}
export interface SearchMatchRow extends RowBase {
  kind: 'match';
  selected: boolean;
  line: MatchLine;
  replaceIcon: string | null;
  dismissIcon: string;
}
export type SearchRow = SearchFileRow | SearchMatchRow;

/** One action button of a result row (Replace, Dismiss). */
export function ActionButton({ act, label, icon }: Readonly<{ act: string; label: string; icon: string }>) {
  return (
    <button type="button" className="ws-ghost ws-search-act" data-act={act} title={label} aria-label={label}>
      <Html html={icon} />
    </button>
  );
}

function MatchText({ line }: Readonly<{ line: MatchLine }>) {
  const { before, text, after, replacement } = line;
  return (
    <>
      <span className="ws-search-before">{before}</span>
      {replacement === null ? (
        <mark>{text}</mark>
      ) : (
        <>
          <del>{text}</del>
          {replacement ? <ins>{replacement}</ins> : null}
        </>
      )}
      <span className="ws-search-after">{after}</span>
    </>
  );
}

function Row({ row }: Readonly<{ row: SearchRow }>) {
  if (row.kind === 'file') {
    return (
      <div className="ws-search-file" tabIndex={0} data-key={row.dataKey} role="treeitem" aria-expanded={!row.collapsed} title={row.title} onClick={row.onClick} onKeyDown={row.onKeyDown} onContextMenu={row.onContextMenu}>
        <span className="ws-file-twistie">
          <Html html={row.chevron} />
        </span>
        <Html html={row.icon} />
        <span className="ws-search-file-name">{row.name}</span>
        <span className="ws-search-file-dir">{row.dir}</span>
        <span className="ws-search-acts">
          {row.replaceIcon !== null ? <ActionButton act="replace-file" label="Replace All in File" icon={row.replaceIcon} /> : null}
          <ActionButton act="dismiss-file" label="Dismiss" icon={row.dismissIcon} />
        </span>
        <span className="ws-search-count">{row.count}</span>
      </div>
    );
  }
  return (
    <div className={`ws-search-match${row.selected ? ' selected' : ''}`} tabIndex={0} data-key={row.dataKey} role="treeitem" title={row.title} onClick={row.onClick} onKeyDown={row.onKeyDown}>
      <span className="ws-search-line">
        <MatchText line={row.line} />
      </span>
      <span className="ws-search-acts">
        {row.replaceIcon !== null ? <ActionButton act="replace" label="Replace" icon={row.replaceIcon} /> : null}
        <ActionButton act="dismiss" label="Dismiss" icon={row.dismissIcon} />
      </span>
    </div>
  );
}

export interface SearchResultsView {
  rows: SearchRow[];
  /** The "Show N more results" button, when there are more to draw. */
  more: { label: string; onClick: () => void } | null;
}

/** The rows of the results (the matches of each file under it) and the button for the next page. */
export function SearchResults({ rows, more }: Readonly<SearchResultsView>) {
  return (
    <>
      {rows.map((row) => (
        <Row key={row.dataKey} row={row} />
      ))}
      {more ? (
        <button type="button" className="ws-search-more" onClick={() => more.onClick()}>
          {more.label}
        </button>
      ) : null}
    </>
  );
}

/** The text of the summary line. */
export function SummaryText({ text }: Readonly<{ text: string }>) {
  return <>{text}</>;
}

/** An option toggle of the query form (searchToggleHtml's markup). */
function SearchToggle({ opt, label, icon, on }: Readonly<{ opt: string; label: string; icon: string; on: boolean }>) {
  return (
    <button type="button" className={`ws-search-opt${on ? ' on' : ''}`} data-opt={opt} title={label} aria-label={label} aria-pressed={on}>
      <Html html={icon} />
    </button>
  );
}

export interface SearchFormProps {
  query: string;
  replace: string;
  include: string;
  exclude: string;
  showReplace: boolean;
  showDetails: boolean;
  matchCase: boolean;
  wholeWord: boolean;
  isRegex: boolean;
  preserveCase: boolean;
  includeIgnored: boolean;
  /** The shortcut of each action, as this platform writes it. */
  keys: { matchCase: string; wholeWord: string; isRegex: string; preserveCase: string; replaceAll: string };
  icons: { replaceToggle: string; matchCase: string; wholeWord: string; isRegex: string; preserveCase: string; replaceAll: string; details: string };
}

/**
 * The Search view: the query form, then the summary line and the results'
 * element (each a React root of its own, drawn by search.tsx). The inputs'
 * values are their starting values (the user types in them).
 */
export function SearchForm(p: Readonly<SearchFormProps>) {
  return (
    <>
      <div className="ws-search-form">
        <button type="button" className="ws-search-replace-toggle" aria-expanded={p.showReplace} title="Toggle Replace" aria-label="Toggle Replace">
          <Html html={p.icons.replaceToggle} />
        </button>
        <div className="ws-search-fields">
          <div className="ws-search-box">
            <input type="text" className="ws-search-input" placeholder="Search" aria-label="Search" spellCheck={false} autoComplete="off" defaultValue={p.query} />
            <span className="ws-search-opts">
              <SearchToggle opt="matchCase" label={`Match Case (${p.keys.matchCase})`} icon={p.icons.matchCase} on={p.matchCase} />
              <SearchToggle opt="wholeWord" label={`Match Whole Word (${p.keys.wholeWord})`} icon={p.icons.wholeWord} on={p.wholeWord} />
              <SearchToggle opt="isRegex" label={`Use Regular Expression (${p.keys.isRegex})`} icon={p.icons.isRegex} on={p.isRegex} />
            </span>
          </div>
          <div className="ws-search-box ws-replace-box" hidden={!p.showReplace}>
            <input type="text" className="ws-replace-input" placeholder="Replace" aria-label="Replace" spellCheck={false} autoComplete="off" defaultValue={p.replace} />
            <span className="ws-search-opts">
              <SearchToggle opt="preserveCase" label={`Preserve Case (${p.keys.preserveCase})`} icon={p.icons.preserveCase} on={p.preserveCase} />
            </span>
            <button type="button" className="ws-search-opt ws-replace-all" title={`Replace All (${p.keys.replaceAll})`} aria-label="Replace All">
              <Html html={p.icons.replaceAll} />
            </button>
          </div>
          <div className="ws-search-details-row">
            <button type="button" className={`ws-search-opt ws-search-ignored${p.includeIgnored ? ' on' : ''}`} data-opt="includeIgnored" title="Also search the files Git ignores, such as .env (not node_modules, nor build folders)" aria-pressed={p.includeIgnored}>
              Include ignored files
            </button>
            <button type="button" className={`ws-search-details-toggle${p.showDetails ? ' on' : ''}`} aria-expanded={p.showDetails} title="Toggle Search Details" aria-label="Toggle Search Details">
              <Html html={p.icons.details} />
            </button>
          </div>
          <div className="ws-search-details" hidden={!p.showDetails}>
            <label className="ws-search-label">
              files to include
              <input type="text" className="ws-search-include" spellCheck={false} autoComplete="off" placeholder="e.g. *.ts, src/**/include" defaultValue={p.include} />
            </label>
            <label className="ws-search-label">
              files to exclude
              <input type="text" className="ws-search-exclude" spellCheck={false} autoComplete="off" placeholder="e.g. *.min.js, dist" defaultValue={p.exclude} />
            </label>
          </div>
        </div>
      </div>
      <div className="ws-search-summary" aria-live="polite" />
      <div className="ws-search-results" role="tree" aria-label="Search results" />
    </>
  );
}
