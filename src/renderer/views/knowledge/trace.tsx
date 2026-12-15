// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Trace view (legacy renderKnowledgeTrace, knTraceGraphHtml,
// knTraceListHtml, knWireGraph in project-knowledge-explore.js): trace_path drawn as a two-sided
// tree that opens one node at a time, since CBM gives the hops of a trace but not the links
// between them, or as two lists.
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, SubmitEvent, MouseEvent } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import { KnIcon } from './components';
import { KnOpt, KnSymbolRow, knErrorText, knField, useFullRedraw, useOnceAfterDraw, useRepaint, viewConnected } from './explore-common';
import { knExpandNode, knOpenSymbolPanel, knOpenTrace, knRunTrace, knTraceState } from './explore-state';
import type { TraceNode, TraceView } from './explore-state';
import type { KnowledgeViewProps } from './registry';
import { knCall, knNumber, knToastError } from './state';
import type { KnProject } from './state';
import { usePainter } from '../../theme/react';

const KN_NODE_W = 172;
const KN_NODE_H = 26;

const riskStyle = (risk: unknown): CSSProperties => ({ '--kn-risk': KnowledgeModel.riskColor(risk) } as CSSProperties);

/** The bar under the graph: the node picked, to read or to trace from (legacy paintBar). */
function NodeBar({ project, folder, d, byId, api }: { project: KnProject; folder: string; d: TraceView; byId: Map<string, TraceNode>; api: { paint: (() => void) | null } }) {
  const painter = usePainter();
  const repaint = useRepaint();
  useLayoutEffect(() => {
    api.paint = repaint;
    return () => { if (api.paint === repaint) api.paint = null; };
  }, [api, repaint]);
  const n = d.selected ? byId.get(d.selected) : undefined;
  if (!n) return null;
  return (
    <>
      <span className="kn-node-bar-name mono" title={n.qn}>{n.qn}</span>
      {n.risk ? <span className="kn-risk" style={painter.style(riskStyle(n.risk))}>{n.risk.toLowerCase()}</span> : null}
      <span className="kn-spacer" />
      <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="node-code" onClick={() => knOpenSymbolPanel(project, folder, n.qn)}><KnIcon name="file" size={11} /><span>Read code</span></button>
      {n.side !== 'root' ? <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="node-trace" onClick={() => knOpenTrace(project, folder, n.qn, n.name)}><KnIcon name="branch" size={11} /><span>Trace from here</span></button> : null}
    </>
  );
}

/** The graph: the layout of the tree as nodes over an SVG of its links (legacy knTraceGraphHtml, knWireGraph). */
export function TraceGraph({ project, folder, d, hostRef, full }: { project: KnProject; folder: string; d: TraceView; hostRef: KnowledgeViewProps['hostRef']; full: () => void }) {
  const painter = usePainter();
  const layout = KnowledgeModel.traceLayout(d.tree, { colWidth: 220, rowHeight: 36 });
  const pad = 16;
  const ox = -layout.minX + pad;
  const width = layout.width - 220 + KN_NODE_W + pad * 2;
  const height = layout.height + pad * 2;
  const byId = new Map(layout.nodes.map(n => [n.id, n]));
  const bar = useRef<{ paint: (() => void) | null }>({ paint: null });
  const onNode = async (e: MouseEvent<HTMLButtonElement>, id: string) => {
    const btn = e.currentTarget;
    const n = byId.get(id);
    if (!n) return;
    d.selected = n.id;
    if (n.expandable && n.side !== 'root') {
      btn.classList.add('loading');
      await knExpandNode(project, folder, d, n);
      if (viewConnected(hostRef)) full();
      return;
    }
    hostRef.current?.querySelectorAll('.kn-node.selected').forEach(el => { el.classList.remove('selected'); });
    btn.classList.add('selected');
    bar.current.paint?.();
  };
  return (
    <>
      <div className="ws-help">Click a node with + to open its next step; pick a node to read or trace it.</div>
      <div className="kn-graph-scroll">
        <div className="kn-graph" style={{ width: `${width}px`, height: `${height}px` }}>
          <svg className="kn-graph-svg" width={width} height={height} aria-hidden="true">
            <defs><marker id="kn-arrowhead" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" className="kn-arrowhead" /></marker></defs>
            {layout.edges.map((edge, i) => {
              const a = byId.get(edge.from);
              const b = byId.get(edge.to);
              if (!a || !b) return null;
              const x1 = a.x + ox + KN_NODE_W;
              const y1 = a.y + pad + KN_NODE_H / 2;
              const x2 = b.x + ox;
              const y2 = b.y + pad + KN_NODE_H / 2;
              const mx = (x1 + x2) / 2;
              return <path d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} className="kn-edge" markerEnd="url(#kn-arrowhead)" key={i} />;
            })}
          </svg>
          {layout.nodes.map(n => (
            <button type="button" key={n.id} className={`kn-node${n.side === 'root' ? ' kn-node--root' : ''}${d.selected === n.id ? ' selected' : ''}`} data-kn-node={n.id}
              style={painter.style({ left: `${n.x + ox}px`, top: `${n.y + pad}px`, width: `${KN_NODE_W}px`, height: `${KN_NODE_H}px`, ...riskStyle(n.risk) })}
              title={`${n.qn}${n.risk ? ` · ${n.risk}` : ''}`} onClick={(e) => { void onNode(e, n.id); }}>
              <span className="kn-node-name">{n.name}</span>{n.expandable ? <span className="kn-node-more" aria-hidden="true">+</span> : null}
            </button>
          ))}
        </div>
      </div>
      <div className="kn-node-bar" data-kn-nodebar=""><NodeBar project={project} folder={folder} d={d} byId={byId} api={bar.current} /></div>
    </>
  );
}

/** The two sides as lists (legacy knTraceListHtml). */
function TraceList({ project, folder, d }: { project: KnProject; folder: string; d: TraceView }) {
  const painter = usePainter();
  const l = d.list as KnowledgeModel.TraceSides;
  const side = (title: string, items: KnowledgeModel.KnowledgeSymbol[], total: number) => (
    <div className="ws-card kn-trace-side"><div className="ws-card-h"><span className="ws-card-title">{title}</span><span className="ws-card-meta">{knNumber(total)}</span></div>
      {items.length
        ? items.map((item, i) => (
          <button type="button" className="kn-result" data-kn-trace={`${title === 'Called by' ? 'c' : 'e'}${i}`} title={item.qn} key={i} onClick={() => knOpenSymbolPanel(project, folder, item.qn)}>
            <span className="kn-hop">{item.hop || ''}</span><span className="kn-risk" style={painter.style(riskStyle(item.risk))}>{item.risk || ''}</span>
            <span className="kn-result-name">{item.name}</span><span className="kn-result-where">{item.file || ''}</span>
          </button>
        ))
        : <div className="ws-card-text muted">None</div>}
    </div>
  );
  return <div className="kn-trace-list">{d.direction !== 'outbound' ? side('Called by', l.callers, l.callersTotal) : null}{d.direction !== 'inbound' ? side('Calls', l.callees, l.calleesTotal) : null}</div>;
}

const DIRECTIONS: [string, string][] = [['both', 'Both ways'], ['inbound', 'Who calls it'], ['outbound', 'What it calls']];

const TracePageView = memo(function TracePageView({ project, folder, state: s, hostRef, full }: KnowledgeViewProps & { full: () => void }) {
  const painter = usePainter();
  const d = knTraceState(s, folder);
  // What the form was written from: the markup of one draw does not follow the data after it.
  const [init] = useState(() => ({ name: d.name, mode: d.mode, direction: d.direction, depth: Number(d.depth) || 3, tests: d.tests }));

  const read = (): void => {
    const typed = knField(hostRef, 'name')?.value ?? '';
    if (typed !== d.name) d.label = null;
    d.name = typed;
    d.mode = knField<HTMLSelectElement>(hostRef, 'mode')?.value ?? d.mode;
    d.direction = knField<HTMLSelectElement>(hostRef, 'direction')?.value ?? d.direction;
    const depth = knField(hostRef, 'depth');
    if (depth) d.depth = Number(depth.value) || 3;
    d.tests = !!knField(hostRef, 'tests')?.checked;
  };
  const run = async (): Promise<void> => {
    read();
    const pending = knRunTrace(project, folder, d);
    full();
    await pending;
    if (viewConnected(hostRef)) full();
  };
  const onSubmit = (e: SubmitEvent<HTMLFormElement>) => { e.preventDefault(); void run(); };
  const onImport = async () => {
    const r = await knCall<{ canceled?: boolean; error?: unknown; sent: number; skipped: number; label: string }>('knowledgeImportTracesFile', project.id, folder, null);
    if (r?.canceled) return;
    if (knToastError(r)) return;
    d.notice = `Recorded ${knNumber(r.sent)} call path${r.sent === 1 ? '' : 's'} as "${r.label}"${r.skipped ? ` (${knNumber(r.skipped)} left out: not two names, or not a path)` : ''}. Names codebase-memory-mcp could not find in the graph are dropped.`;
    full();
  };
  const pickShow = (show: string) => () => {
    if (d.show === show) return;
    d.show = show;
    if (d.name.trim()) void run(); else full();
  };

  useOnceAfterDraw(() => {
    if (d.autorun) { d.autorun = false; void run(); }
  });

  let content;
  if (d.error) content = <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  else if (d.loading) content = <div className="kn-loading">Tracing…</div>;
  else if (d.ambiguity) {
    content = (
      <>
        <div className="ws-help">{d.ambiguity.message}</div>
        <div className="kn-results">
          {d.ambiguity.suggestions.map((item, i) => <KnSymbolRow item={item} id={`a${i}`} key={i} onClick={() => { d.name = item.qn; d.label = item.name; void run(); }} />)}
        </div>
      </>
    );
  } else if (d.raw) content = <><div className="ws-help">No calls in this mode. CBM answered:</div><pre className="kn-source">{JSON.stringify(d.raw, null, 2)}</pre></>;
  else if (d.show === 'graph' && d.tree) content = <TraceGraph project={project} folder={folder} d={d} hostRef={hostRef} full={full} />;
  else if (d.show === 'list' && d.list) content = <TraceList project={project} folder={folder} d={d} />;
  else content = <div className="kn-empty">Trace a function: who calls it, what it calls, and how risky a change to each one is. Open one from Search with Trace, or type its name.</div>;

  return (
    <div className="kn-page">
      <form className="kn-search-bar" data-kn-form="" onSubmit={onSubmit}>
        <input type="text" className="ws-input kn-search-input mono" data-kn-field="name" defaultValue={init.name} placeholder="function name or qualified name" spellCheck={false} aria-label="Function" />
        <select className="ws-select" data-kn-field="mode" aria-label="What to follow">{KnowledgeModel.TRACE_MODES.map(m => <KnOpt key={m.id} value={m.id} label={m.label} selected={m.id === init.mode} title={m.hint} />)}</select>
        <select className="ws-select" data-kn-field="direction" aria-label="Direction">{DIRECTIONS.map(([v, l]) => <KnOpt key={v} value={v} label={l} selected={v === init.direction} />)}</select>
        <button type="submit" className="ws-btn ws-btn--primary"><KnIcon name="branch" size={12} /><span>Trace</span></button>
      </form>
      <div className="kn-search-options">
        <div className="kn-seg" role="tablist" aria-label="Show as">
          <button type="button" className={`kn-seg-btn${d.show === 'graph' ? ' active' : ''}`} data-kn-show="graph" onClick={pickShow('graph')}>Graph</button>
          <button type="button" className={`kn-seg-btn${d.show === 'list' ? ' active' : ''}`} data-kn-show="list" onClick={pickShow('list')}>List</button>
        </div>
        {d.show === 'list' ? <label className="ws-check">Steps <input type="number" className="ws-input kn-num" min={1} max={10} data-kn-field="depth" defaultValue={init.depth} /></label> : null}
        <label className="ws-check"><input type="checkbox" data-kn-field="tests" defaultChecked={init.tests} />Include tests</label>
        <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="import-traces" title="Record call paths seen while the program ran (JSON: [{ path: [caller, …, callee], count }] or [{ caller, callee }]), so the Lens can mark the hops that ran" onClick={() => { void onImport(); }}><KnIcon name="plus" size={11} /><span>Import runtime traces…</span></button>
        <span className="kn-legend">{KnowledgeModel.RISKS.map(r => <span className="kn-risk" style={painter.style(riskStyle(r))} key={r}>{r.toLowerCase()}</span>)}</span>
      </div>
      {d.notice ? <div className="ws-help kn-trace-notice">{d.notice}</div> : null}
      <div className="kn-trace-body">{content}</div>
    </div>
  );
});

export function KnowledgeTrace(props: KnowledgeViewProps) {
  const [gen, full] = useFullRedraw();
  return <TracePageView key={gen} {...props} full={full} />;
}
