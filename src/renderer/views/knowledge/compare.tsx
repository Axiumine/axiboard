// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Compare view (legacy renderKnowledgeCompare, knCompareListHtml in
// project-knowledge-analysis.js): compare_graphs between two folders of the project, such as a
// worktree and its main checkout.
import { memo } from 'react';
import type { SubmitEvent } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { Comparison } from '../../../../shared/src/knowledge-model';
import { pathBasename } from '../worktrees/worktrees-list';
import { KnNotice } from './components';
import { KnOpt, knErrorText, useFullRedraw, viewConnected } from './explore-common';
import type { KnowledgeViewProps } from './registry';
import { knCall, knNumber, knViewData } from './state';
import type { KnTabState } from './state';

/** The Compare view's data (legacy knCompareState): one for the project, not one per folder. */
export interface CompareView {
  init?: boolean;
  base: string | null;
  target: string | null;
  result: Comparison | null;
  loading: boolean;
  error: unknown;
  [key: string]: unknown;
}

export function knCompareState(s: KnTabState): CompareView {
  const d = knViewData<CompareView>(s, 'compare', '*');
  if (!d.init) Object.assign(d, { init: true, base: null, target: null, result: null, loading: false, error: null });
  return d;
}

export function KnCompareList({ title, items, kind }: { title: string; items: Comparison['addedNodes'] | Comparison['addedEdges']; kind: 'nodes' | 'edges' }) {
  const rows = kind === 'nodes'
    ? (items as Comparison['addedNodes']).slice(0, 300).map((n, i) => (
      <div className="kn-result kn-result--static" key={i}><span className="kn-result-name">{n.name}</span>{n.label ? <span className="kn-label">{n.label}</span> : null}<span className="kn-result-where">{n.file || ''}</span></div>
    ))
    : (items as Comparison['addedEdges']).slice(0, 300).map((e, i) => (
      <div className="kn-result kn-result--static" key={i}><span className="kn-result-name mono">{e.from}</span><span className="kn-arrow">→</span><span className="kn-result-name mono">{e.to}</span><span className="kn-label kn-label--muted">{e.type || ''}</span></div>
    ));
  return (
    <div className="ws-card"><div className="ws-card-h"><span className="ws-card-title">{title}</span><span className="ws-card-meta">{knNumber(items.length)}</span></div>
      <div className="kn-results kn-gap-list">{rows.length ? rows : <div className="ws-card-text muted">None</div>}</div></div>
  );
}

const ComparePageView = memo(function ComparePageView({ project, state: s, hostRef, full }: KnowledgeViewProps & { full: (sync?: boolean) => void }) {
  const d = knCompareState(s);
  const indexed = (s.status?.folders || []).filter(f => f.indexed);
  if (indexed.length < 2) {
    return <div className="kn-page"><KnNotice title="Compare needs two indexed folders" text="Compare puts two code graphs of this project side by side, such as a worktree and its main checkout: the symbols and calls one has and the other lacks. Index a second folder first. To see what a branch or uncommitted work changes, use Impact." /></div>;
  }
  if (!indexed.some(f => f.path === d.base)) d.base = (indexed[0] as { path: string }).path;
  if (!indexed.some(f => f.path === d.target) || d.target === d.base) d.target = ((indexed.find(f => f.path !== d.base) || indexed[1]) as { path: string }).path;
  const options = (sel: string | null) => indexed.map(f => <KnOpt key={f.path} value={f.path} label={pathBasename(f.path)} selected={f.path === sel} />);
  const r = d.result;
  let content;
  if (d.error) content = <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  else if (d.loading) content = <div className="kn-loading">Comparing…</div>;
  else if (!r) content = <div className="kn-empty">Pick the two folders, then Compare.</div>;
  else {
    content = (
      <>
        <div className="kn-results-meta">{`${pathBasename(d.base as string)}: ${knNumber(r.base.nodes)} nodes · ${pathBasename(d.target as string)}: ${knNumber(r.target.nodes)} nodes`}{r.partial ? <> · <span className="kn-error-text">partial: codebase-memory-mcp cut its lists short, so some symbols both have may show up as added and removed</span></> : null}</div>
        <div className="kn-impact-grid">
          <KnCompareList title={`Only in ${pathBasename(d.target as string)}`} items={r.addedNodes} kind="nodes" />
          <KnCompareList title={`Only in ${pathBasename(d.base as string)}`} items={r.removedNodes} kind="nodes" />
          <KnCompareList title="Calls added" items={r.addedEdges} kind="edges" />
          <KnCompareList title="Calls removed" items={r.removedEdges} kind="edges" />
        </div>
      </>
    );
  }
  const onSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    d.base = hostRef.current?.querySelector<HTMLSelectElement>('[data-kn-field="base"]')?.value ?? d.base;
    d.target = hostRef.current?.querySelector<HTMLSelectElement>('[data-kn-field="target"]')?.value ?? d.target;
    if (d.base === d.target) return;
    d.loading = true;
    d.error = null;
    full();
    const res = await knCall('knowledgeCompare', project.id, d.base, d.target, { limit: 1000 });
    d.loading = false;
    if (res?.error) d.error = res.error; else d.result = KnowledgeModel.compareModel(res);
    if (viewConnected(hostRef)) full();
  };
  return (
    <div className="kn-page">
      <form className="kn-search-bar" data-kn-form="" onSubmit={(e) => { void onSubmit(e); }}>
        <select className="ws-select" data-kn-field="base" aria-label="From">{options(d.base)}</select>
        <span className="kn-arrow">→</span>
        <select className="ws-select" data-kn-field="target" aria-label="To">{options(d.target)}</select>
        <button type="submit" className="ws-btn ws-btn--primary">Compare</button>
      </form>
      {content}
    </div>
  );
});

export function KnowledgeCompare(props: KnowledgeViewProps) {
  const [gen, full] = useFullRedraw();
  return <ComparePageView key={gen} {...props} full={full} />;
}
