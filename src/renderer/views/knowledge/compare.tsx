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
import { maybe } from '../../../common/maybe';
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
  const d = knViewData(s, 'compare', '*');
  if (!d.init) Object.assign(d, { init: true, base: null, target: null, result: null, loading: false, error: null });
  return d;
}

type CompareListProps = { title: string } & ({ items: Comparison['addedNodes']; kind: 'nodes' } | { items: Comparison['addedEdges']; kind: 'edges' });

export function KnCompareList({ title, items, kind }: CompareListProps) {
  const rows =
    kind === 'nodes'
      ? items.slice(0, 300).map((n, i) => (
          <div className="kn-result kn-result--static" key={i}>
            <span className="kn-result-name">{n.name}</span>
            {n.label ? <span className="kn-label">{n.label}</span> : null}
            <span className="kn-result-where">{n.file || ''}</span>
          </div>
        ))
      : items.slice(0, 300).map((e, i) => (
          <div className="kn-result kn-result--static" key={i}>
            <span className="kn-result-name mono">{e.from}</span>
            <span className="kn-arrow">→</span>
            <span className="kn-result-name mono">{e.to}</span>
            <span className="kn-label kn-label--muted">{e.type || ''}</span>
          </div>
        ));
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">{title}</span>
        <span className="ws-card-meta">{knNumber(items.length)}</span>
      </div>
      <div className="kn-results kn-gap-list">{rows.length ? rows : <div className="ws-card-text muted">None</div>}</div>
    </div>
  );
}

/** What stands under the form: an error, the wait, or the symbols and calls one folder has and the other lacks. */
function CompareResult({ d }: Readonly<{ d: CompareView }>) {
  const r = d.result;
  if (d.error) return <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  if (d.loading) return <div className="kn-loading">Comparing…</div>;
  if (!r) return <div className="kn-empty">Pick the two folders, then Compare.</div>;
  return (
    <>
      <div className="kn-results-meta">
        {`${pathBasename(d.base)}: ${knNumber(r.base.nodes)} nodes · ${pathBasename(d.target)}: ${knNumber(r.target.nodes)} nodes`}
        {r.partial ? (
          <>
            {' '}
            · <span className="kn-error-text">partial: codebase-memory-mcp cut its lists short, so some symbols both have may show up as added and removed</span>
          </>
        ) : null}
      </div>
      <div className="kn-impact-grid">
        <KnCompareList title={`Only in ${pathBasename(d.target)}`} items={r.addedNodes} kind="nodes" />
        <KnCompareList title={`Only in ${pathBasename(d.base)}`} items={r.removedNodes} kind="nodes" />
        <KnCompareList title="Calls added" items={r.addedEdges} kind="edges" />
        <KnCompareList title="Calls removed" items={r.removedEdges} kind="edges" />
      </div>
    </>
  );
}

/** The two folders the form holds, into the data. */
function readCompareForm(d: CompareView, hostRef: KnowledgeViewProps['hostRef']): void {
  d.base = hostRef.current?.querySelector<HTMLSelectElement>('[data-kn-field="base"]')?.value ?? d.base;
  d.target = hostRef.current?.querySelector<HTMLSelectElement>('[data-kn-field="target"]')?.value ?? d.target;
}

/** Ask for the comparison of the two folders picked, and draw the page as it goes. */
async function runCompare(projectId: string, d: CompareView, hostRef: KnowledgeViewProps['hostRef'], full: () => void): Promise<void> {
  readCompareForm(d, hostRef);
  if (d.base === d.target) return;
  d.loading = true;
  d.error = null;
  full();
  const res = await knCall('knowledgeCompare', projectId, d.base, d.target, { limit: 1000 });
  d.loading = false;
  const failed = maybe(res)?.error;
  if (failed) d.error = failed;
  else d.result = KnowledgeModel.compareModel(res);
  if (viewConnected(hostRef)) full();
}

const ComparePageView = memo(function ComparePageView({ project, state: s, hostRef, full }: KnowledgeViewProps & { full: (sync?: boolean) => void }) {
  const d = knCompareState(s);
  const indexed = (s.status?.folders || []).filter((f) => f.indexed);
  const [first, second] = indexed;
  if (!first || !second) {
    return (
      <div className="kn-page">
        <KnNotice title="Compare needs two indexed folders" text="Compare puts two code graphs of this project side by side, such as a worktree and its main checkout: the symbols and calls one has and the other lacks. Index a second folder first. To see what a branch or uncommitted work changes, use Impact." />
      </div>
    );
  }
  if (!indexed.some((f) => f.path === d.base)) d.base = first.path;
  if (!indexed.some((f) => f.path === d.target) || d.target === d.base) d.target = (indexed.find((f) => f.path !== d.base) || second).path;
  const options = (sel: string | null) => indexed.map((f) => <KnOpt key={f.path} value={f.path} label={pathBasename(f.path)} selected={f.path === sel} />);
  const onSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    void runCompare(project.id, d, hostRef, full);
  };
  return (
    <div className="kn-page">
      <form className="kn-search-bar" data-kn-form="" onSubmit={onSubmit}>
        <select className="ws-select" data-kn-field="base" aria-label="From">
          {options(d.base)}
        </select>
        <span className="kn-arrow">→</span>
        <select className="ws-select" data-kn-field="target" aria-label="To">
          {options(d.target)}
        </select>
        <button type="submit" className="ws-btn ws-btn--primary">
          Compare
        </button>
      </form>
      <CompareResult d={d} />
    </div>
  );
});

export function KnowledgeCompare(props: Readonly<KnowledgeViewProps>) {
  const [gen, full] = useFullRedraw();
  return <ComparePageView key={gen} {...props} full={full} />;
}
