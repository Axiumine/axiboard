// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The symbol panel the Search and Trace views open (legacy knRenderSymbol, knSourceHtml,
// knNamesHtml in project-knowledge-explore.js): get_code_snippet with the symbol's neighbours and
// the outline of its file.
import { Fragment, useLayoutEffect } from 'react';
import type { ReactNode } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { Ambiguity, Outline, Snippet } from '../../../../shared/src/knowledge-model';
import { textOr } from '../../../common/unknown-values';
import { SvgIcon } from '../worktrees/SvgIcon';
import { KnIcon } from './components';
import { KnSymbolRow, knErrorText, useAlive, useRepaint } from './explore-common';
import { knLoadSymbol, knOpenSymbolPanel, knOpenTrace } from './explore-state';
import type { SearchView } from './explore-state';
import { knFolderSearchIcon } from './icons';
import { knNumber, knOpenInFiles, knRedraw, knRelPath } from './state';
import type { KnProject } from './state';

/** A source as numbered lines, one marked (legacy knSourceHtml). */
export function KnSource({ source, start, mark }: Readonly<{ source: unknown; start?: number | null; mark?: number | null }>) {
  const lines = textOr(source).replace(/\n$/, '').split('\n');
  const first = Number(start) || 1;
  return (
    <pre className="kn-source">
      {lines.map((text, i) => (
        <span className={`kn-src-line${first + i === mark ? ' kn-src-line--mark' : ''}`} key={i}>
          <span className="kn-src-no">{first + i}</span>
          {text || ' '}
        </span>
      ))}
    </pre>
  );
}

/** The callers or callees of a symbol as links to them (legacy knNamesHtml). */
export function KnNames({ names, kind, onName }: Readonly<{ names: string[]; kind: string; onName: (name: string) => void }>) {
  if (!names.length) return <span className="ws-help">None</span>;
  // CBM gives these as names already (a module is its file name, dots and all).
  return (
    <>
      {names.slice(0, 40).map((n, i) => (
        <Fragment key={i}>
          {i ? <span className="kn-arrow">·</span> : null}
          <button type="button" className="kn-sym-link" data-kn-name={n} data-kn-dir={kind} onClick={() => onName(n)}>
            {n}
          </button>
        </Fragment>
      ))}
    </>
  );
}

/** The lines of a symbol, after its file: its first, and its last when that is another one. */
function linesOf(x: Snippet): string {
  if (!x.start) return '';
  const end = x.end && x.end !== x.start ? `-${x.end}` : '';
  return `:${x.start}${end}`;
}

/** Where a symbol is in the folder: its file and its lines. */
function symbolWhere(folder: string, x: Snippet): string {
  return x.file ? `${knRelPath(folder, x.file) || x.file}${linesOf(x)}` : '';
}

/** The symbols of the file the symbol is in, to open one of them. */
function FileOutline({ outline, current, onOpen }: Readonly<{ outline: Outline; current: string; onOpen: (qn: string) => void }>) {
  return (
    <details className="kn-outline">
      <summary>{`Outline of the file · ${knNumber(outline.total)}`}</summary>
      {outline.items.map((item, i) => (
        <button type="button" className={`kn-outline-row${item.qn === current ? ' current' : ''}`} data-kn-outline={i} key={i} onClick={() => onOpen(item.qn)}>
          <span className="kn-label">{item.label || ''}</span>
          <span>{item.name}</span>
          <span className="kn-result-where">{item.start || ''}</span>
        </button>
      ))}
    </details>
  );
}

interface SymbolDetailProps {
  project: KnProject;
  folder: string;
  symbol: Snippet;
  outline: Outline | null;
  close: ReactNode;
}

/** A symbol that was read: where it is, its neighbours, its source and the outline of its file. */
function SymbolDetail({ project, folder, symbol: x, outline, close }: Readonly<SymbolDetailProps>) {
  const open = (qn: string) => knOpenSymbolPanel(project, folder, qn);
  return (
    <>
      <div className="kn-symbol-head">
        <span className="kn-symbol-title" title={x.qn}>
          {x.name}
        </span>
        {x.label ? <span className="kn-label">{x.label}</span> : null}
        <span className="kn-spacer" />
        <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="trace-symbol" title="Who calls it and what it calls" onClick={() => knOpenTrace(project, folder, x.qn, x.name)}>
          <KnIcon name="branch" size={11} />
          <span>Trace</span>
        </button>
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          data-kn-act="open-symbol"
          onClick={() => {
            void knOpenInFiles(project, folder, x.file, x.start);
          }}
        >
          <SvgIcon html={knFolderSearchIcon(11)} />
          <span>Open in Files</span>
        </button>
        {close}
      </div>
      <div className="kn-symbol-where mono">{symbolWhere(folder, x)}</div>
      <div className="kn-symbol-links">
        <b>{`Called by ${knNumber(x.callers)}`}</b>
        <KnNames names={x.callerNames} kind="in" onName={open} />
      </div>
      <div className="kn-symbol-links">
        <b>{`Calls ${knNumber(x.callees)}`}</b>
        <KnNames names={x.calleeNames} kind="out" onName={open} />
      </div>
      <KnSource source={x.source} start={x.sourceMode === 'outline' ? null : x.start} />
      {outline && outline.items.length ? <FileOutline outline={outline} current={x.qn} onOpen={open} /> : null}
    </>
  );
}

/** The button that closes the panel. */
function closeButton(project: KnProject, d: SearchView): ReactNode {
  return (
    <button
      type="button"
      className="ws-ghost ws-ghost--sm kn-close"
      data-kn-act="close-symbol"
      title="Close"
      aria-label="Close"
      onClick={() => {
        d.symbol = null;
        knRedraw(project);
      }}
    >
      <KnIcon name="x" size={12} />
    </button>
  );
}

/** A name that stands for several symbols: pick one. */
function SymbolChoice({ ambiguity, close, onOpen }: Readonly<{ ambiguity: Ambiguity; close: ReactNode; onOpen: (qn: string) => void }>) {
  return (
    <>
      <div className="kn-symbol-head">
        <span className="kn-symbol-title">Which one?</span>
        {close}
      </div>
      <div className="ws-help">{ambiguity.message}</div>
      <div className="kn-results">
        {ambiguity.suggestions.map((item, i) => (
          <KnSymbolRow item={item} id={i} key={i} onClick={() => onOpen(item.qn)} />
        ))}
      </div>
    </>
  );
}

/** The panel's content: loading, a failure, a choice between symbols, or the symbol. */
export function KnSymbolPanel({ project, folder, d }: Readonly<{ project: KnProject; folder: string; d: SearchView }>) {
  const sym = d.symbol;
  const repaint = useRepaint();
  const alive = useAlive();
  const needsLoad = !!sym && !sym.error && !sym.ambiguity && !sym.data;
  // Legacy: drawing the panel without the symbol starts reading it, once (a second draw while it reads does not).
  useLayoutEffect(() => {
    if (!sym || !needsLoad || sym.loading) return;
    void knLoadSymbol(project, folder, sym).then(() => {
      if (alive.current && d.symbol === sym) repaint();
    });
    // The panel draws once from the data, and again when the read is done.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the read starts at the panel's first draw only, as the legacy renderer did: a later draw of the same panel starts none
  }, []);
  if (!sym) return null;
  const close = closeButton(project, d);
  const open = (qn: string) => knOpenSymbolPanel(project, folder, qn);
  if (sym.error)
    return (
      <>
        <div className="kn-symbol-head">{close}</div>
        <div className="kn-notice-error">{knErrorText(sym.error)}</div>
      </>
    );
  if (sym.ambiguity) return <SymbolChoice ambiguity={sym.ambiguity} close={close} onOpen={open} />;
  if (!sym.data) {
    return (
      <>
        <div className="kn-symbol-head">{close}</div>
        <div className="kn-loading">{`Reading ${KnowledgeModel.shortName(sym.qn)}…`}</div>
      </>
    );
  }
  return <SymbolDetail project={project} folder={folder} symbol={sym.data} outline={sym.outline} close={close} />;
}
