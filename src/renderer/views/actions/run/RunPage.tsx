// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A run's summary page and its Usage tab (actions-run-view.js: actRunPageHtml
// and what it is made of), as React with the legacy markup. The clicks are
// the ones of the page's data-act attributes, handled by the view around it.
import * as React from 'react';
import { ACT_ICONS, PICONS, StateIcon } from './icons';
import { AM, plural, relative } from './format';
import type { Annotation, AnnotationEntry, Artifact, JobInfo, RunAnswer } from './types';

export type OnAct = (event: React.MouseEvent<HTMLElement>) => void;

/** The copy button: the address goes to the clipboard and the glyph shows a check for a moment. */
function CopyTool({ url, label, title }: { url: string; label: string; title: string }): React.ReactElement {
  const [done, setDone] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = () => {
    const api = (window as unknown as { api?: { writeClipboard?: (text: string) => void } }).api;
    api?.writeClipboard?.(url);
    setDone(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 1200);
  };
  return <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="link-copy" data-url={url} data-title={label} title={title} aria-label={title} onClick={copy}>{done ? PICONS.check(13) : PICONS.link(13)}</button>;
}

export function LinkTools({ url, label, onAct }: { url: string | undefined; label: string; onAct: OnAct }): React.ReactElement | null {
  if (!url) return null;
  const tool = (act: string, title: string, icon: React.ReactElement) => (
    <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act={act} data-url={url} data-title={label} title={title} aria-label={title} onClick={onAct}>{icon}</button>
  );
  return (
    <span className="pr-link-tools" role="group" aria-label={`${label} on GitHub`}>
      <CopyTool url={url} label={label} title={`Copy the address: ${url}`} />
      {tool('link-view', 'Open here', PICONS.panel(13))}
      {tool('link-window', 'Open in a window of its own', PICONS.popOut(13))}
      {tool('link-browser', 'Open in the browser', PICONS.globe(13))}
    </span>
  );
}

export function RunHead({ answer, canWrite, onAct }: { answer: RunAnswer; canWrite: boolean; onAct: OnAct }): React.ReactElement {
  const run = answer.run;
  const state = AM.runState(run.status, run.conclusion);
  const active = AM.isActive(run.status);
  const attempts = answer.attempts || run.attempt || 1;
  return (
    <div className="act-page-head">
      <div className="act-page-title">
        <button type="button" className="act-back act-back--inline" data-act="back" title="Back" aria-label="Back" onClick={onAct}>{PICONS.back(12)}</button>
        <StateIcon state={state} size={18} />
        <h2>{run.title || run.workflow} <span className="act-number">#{run.number}</span></h2>
      </div>
      <div className="act-page-actions">
        {attempts > 1 ? (
          <button type="button" className="ws-btn ws-btn--sm" data-act="attempt-menu" aria-haspopup="menu" title="This run's attempts" onClick={onAct}>
            {answer.attempt === attempts ? `Latest #${attempts}` : `Attempt #${answer.attempt}`}{PICONS.chevronDown(10)}
          </button>
        ) : null}
        {canWrite && !active ? (
          <button type="button" className="ws-btn ws-btn--sm" data-act="rerun-menu" aria-haspopup="menu" onClick={onAct}>{PICONS.refresh(11)}<span>Re-run jobs</span>{PICONS.chevronDown(10)}</button>
        ) : null}
        {canWrite && active ? (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--danger" data-act="cancel-run" onClick={onAct}>{ACT_ICONS.stop(11)}<span>Cancel workflow</span></button>
        ) : null}
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="run-more" title="More" aria-label="More actions for this run" onClick={onAct}>{PICONS.dots(13)}</button>
        <LinkTools url={run.url} label={`${run.workflow} #${run.number}`} onAct={onAct} />
      </div>
    </div>
  );
}

function SummaryBox({ answer, now, onAct }: { answer: RunAnswer; now: Date; onAct: OnAct }): React.ReactElement {
  const run = answer.run;
  const state = AM.runState(run.status, run.conclusion);
  const who = run.triggeringActor || run.actor || '';
  const pr = (run.pullRequests || [])[0];
  let detail: React.ReactNode;
  if (run.event === 'push') {
    detail = <>{who} pushed <button type="button" className="act-link act-mono" data-act="open-commit" data-sha={run.sha} onClick={onAct}>{AM.shortSha(run.sha)}</button></>;
  } else if (pr) {
    detail = <>{who} · <button type="button" className="act-link" data-act="open-pr" data-number={pr.number} onClick={onAct}>#{pr.number}</button></>;
  } else detail = AM.triggerText(run);
  const duration = AM.formatDuration(AM.runDuration(run, now.getTime(), answer.jobs));
  return (
    <div className="act-summary-box">
      <div className="act-summary-cell act-summary-cell--wide"><div className="act-k">Triggered via {AM.eventWords(run.event)} {relative(run.createdAt, now)}</div><div className="act-v">{detail} {run.branch ? <span className="act-branch">{run.branch}</span> : null}</div></div>
      <div className="act-summary-cell"><div className="act-k">Status</div><div className="act-v">{state.label}</div></div>
      <div className="act-summary-cell"><div className="act-k">Total duration</div><div className="act-v">{duration || '–'}</div></div>
      <div className="act-summary-cell"><div className="act-k">Artifacts</div><div className="act-v">{(answer.artifacts || []).length || '–'}</div></div>
    </div>
  );
}

/** What a run waits for: a fork's approval, a review of its deployments, its concurrency group. */
export function Waits({ answer, canWrite, now, onAct }: { answer: RunAnswer; canWrite: boolean; now: Date; onAct: OnAct }): React.ReactElement {
  const run = answer.run;
  const parts: React.ReactElement[] = [];
  if (run.conclusion === 'action_required') {
    parts.push(
      <div key="fork" className="act-banner act-banner--action">
        <span>{ACT_ICONS.action(13)} This workflow run needs a maintainer's approval: it comes from a fork of a first-time contributor.</span>
        {canWrite ? <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="approve-fork" onClick={onAct}>Approve and run</button> : null}
      </div>,
    );
  }
  const pending = answer.pendingDeployments || [];
  if (pending.length) {
    const canReview = pending.some(p => p.canApprove);
    parts.push(
      <div key="review" className="act-review">
        <div className="act-review-head">{ACT_ICONS.waiting(14)}<span>{pending.length === 1 ? `${pending[0].environment.name} needs approval to start deploying changes.` : `${pending.length} environments need approval to start deploying changes.`}</span>
          {canReview ? <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="review-deployments" onClick={onAct}>Review deployments</button> : <span className="act-subtle">You are not one of their reviewers.</span>}</div>
        <ul className="act-review-list">{pending.map((p, i) => {
          let timer = '';
          if (p.waitTimer && p.waitTimerStartedAt) {
            const ends = Date.parse(p.waitTimerStartedAt) + p.waitTimer * 60_000;
            timer = ends > now.getTime() ? ` · wait timer: deploys ${relative(new Date(ends).toISOString(), now)}` : ' · wait timer done';
          }
          const reviewers = (p.reviewers || []).map(r => r.name).filter(Boolean);
          return <li key={i}><strong>{p.environment.name}</strong>{reviewers.length ? ` · reviewers: ${reviewers.join(', ')}` : ''}{timer}</li>;
        })}</ul>
      </div>,
    );
  }
  const approvals = answer.approvals || [];
  if (approvals.length) {
    parts.push(
      <div key="approvals" className="act-approvals">{approvals.map((a, i) => (
        <div key={i}>{a.state === 'approved' ? ACT_ICONS.success(12) : ACT_ICONS.failure(12)} <strong>{a.user}</strong> {a.state} {a.environments.join(', ')}{a.comment ? `: ${a.comment}` : ''}</div>
      ))}</div>,
    );
  }
  (answer.concurrency || []).forEach((group, i) => {
    const members = group.members || [];
    const me = members.find(m => String(m.runId) === String(run.id));
    const position = me && Number.isFinite(me.position) ? ` (position ${(me.position as number) + 1} of ${members.length})` : '';
    parts.push(<div key={`c${i}`} className="act-banner act-banner--quiet"><span>{ACT_ICONS.queued(12)} Waiting in the concurrency group <code>{group.name}</code>{position}.</span></div>);
  });
  return <>{parts}</>;
}

type Node = ReturnType<typeof AM.graphLayout>['nodes'][number];

function GraphNode({ node, open, onAct }: { node: Node; open: boolean; onAct: OnAct }): React.ReactElement {
  const time = node.durationMs !== null ? <span className="act-node-time">{AM.formatDuration(node.durationMs)}</span> : null;
  if (!node.group) {
    const job = node.jobs[0];
    if (!job) return <div className="act-node act-node--idle" data-node={node.key} title="Not started"><StateIcon state={node.state} size={14} /><span className="act-node-name">{node.name}</span></div>;
    return <button type="button" className="act-node" data-node={node.key} data-act="open-job" data-id={job.id} title={job.name} onClick={onAct}><StateIcon state={node.state} size={14} /><span className="act-node-name">{node.name}</span>{time}</button>;
  }
  const title = node.kind === 'reusable' ? node.name : `Matrix: ${node.name}`;
  return (
    <div className="act-node act-node--group" data-node={node.key}>
      <div className="act-node-head"><StateIcon state={node.state} size={14} /><span className="act-node-name">{title}</span>{time}</div>
      <div className="act-node-sub">{node.jobs.length ? `${node.done} of ${plural(node.jobs.length, 'job')} completed` : 'Not started'}</div>
      {node.jobs.length ? (open ? (
        <>
          <div className="act-node-jobs">{node.jobs.map(job => (
            <button key={job.id} type="button" className="act-node-job" data-act="open-job" data-id={job.id} title={job.name} onClick={onAct}><StateIcon state={AM.runState(job.status, job.conclusion)} size={12} /><span>{job.name}</span></button>
          ))}</div>
          <button type="button" className="act-link act-node-toggle" data-act="graph-toggle" data-key={node.key} onClick={onAct}>Show less</button>
        </>
      ) : <button type="button" className="act-link act-node-toggle" data-act="graph-toggle" data-key={node.key} onClick={onAct}>Show all jobs</button>) : null}
    </div>
  );
}

/** The lines between the graph's boxes (actDrawEdges): the svg's size and one path per edge, measured from the laid out boxes. */
interface EdgeLayout { width: number; height: number; paths: string[] }

function measureEdges(graph: HTMLElement, edges: { from: string; to: string }[]): EdgeLayout {
  const box = (key: string) => {
    const el = graph.querySelector<HTMLElement>(`[data-node="${CSS.escape(key)}"]`);
    if (!el) return null;
    let x = 0;
    let y = 0;
    for (let n: HTMLElement | null = el; n && n !== graph; n = n.offsetParent as HTMLElement | null) { x += n.offsetLeft; y += n.offsetTop; }
    return { x, y, w: el.offsetWidth, h: el.offsetHeight };
  };
  const paths: string[] = [];
  for (const edge of edges) {
    const a = box(edge.from);
    const b = box(edge.to);
    if (!a || !b) continue;
    const x1 = a.x + a.w;
    const y1 = a.y + Math.min(a.h / 2, 18);
    const x2 = b.x;
    const y2 = b.y + Math.min(b.h / 2, 18);
    const mid = (x1 + x2) / 2;
    paths.push(`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`);
  }
  return { width: graph.scrollWidth, height: graph.scrollHeight, paths };
}

/** The zoom at which the graph's columns fit the room the graph scrolls in, never above 1 (actFitZoom). */
export function fitZoom(scroller: Element | null | undefined): number {
  const graph = scroller?.querySelector<HTMLElement>('.act-graph');
  const last = graph?.lastElementChild as HTMLElement | null | undefined;
  if (!graph || !last || !scroller) return 1;
  const zoom = graph.style.zoom;
  // Measured at zoom 1 (set as the number the legacy actFitZoom set: a page reads it back as '1').
  (graph.style as unknown as { zoom: unknown }).zoom = 1;
  const natural = last.offsetLeft + last.offsetWidth;
  graph.style.zoom = zoom;
  if (!natural) return 1;
  return Math.min(1, Math.max(0.4, Math.floor((((scroller as HTMLElement).clientWidth - 32) / natural) * 100) / 100));
}

function Graph({ answer, open, zoom, now, onAct }: { answer: RunAnswer; open: Set<string>; zoom: number; now: Date; onAct: OnAct }): React.ReactElement | null {
  const graph = AM.graphLayout(answer.workflow?.jobs || [], answer.jobs || [], now.getTime(), !AM.isActive(answer.run.status));
  const ref = React.useRef<HTMLDivElement>(null);
  const [lines, setLines] = React.useState<EdgeLayout | null>(null);
  // The lines wait for the layout (a frame after each paint); the state is set only when they moved.
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const frame = requestAnimationFrame(() => {
      const next = measureEdges(el, graph.edges);
      setLines(was => (was && was.width === next.width && was.height === next.height && was.paths.join('|') === next.paths.join('|') ? was : next));
    });
    return () => cancelAnimationFrame(frame);
  });
  return <GraphBody graph={graph} open={open} zoom={zoom} workflow={answer.workflow} onAct={onAct} graphRef={ref} lines={lines} />;
}

/** The graph of a run's jobs laid out (actGraphHtml): its columns, the zoom tools, and why it follows GitHub's list when the file could not be read. */
export function GraphBody({ graph, open, zoom, workflow, onAct, graphRef, lines }: {
  graph: ReturnType<typeof AM.graphLayout>; open: Set<string>; zoom: number; workflow?: RunAnswer['workflow']; onAct: OnAct; graphRef?: React.Ref<HTMLDivElement>; lines?: EdgeLayout | null;
}): React.ReactElement | null {
  if (!graph.nodes.length) return null;
  return (
    <div className="act-section act-graph-wrap">
      <div className="act-graph-tools" role="group" aria-label="Zoom">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="zoom" data-by="-1" title="Zoom out" aria-label="Zoom out" onClick={onAct}>−</button>
        <button type="button" className="ws-btn ws-btn--sm" data-act="zoom" data-by="0" title="Fit to window" onClick={onAct}>Fit</button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="zoom" data-by="1" title="Zoom in" aria-label="Zoom in" onClick={onAct}>+</button>
      </div>
      <div className="act-graph-scroll">
        <div className="act-graph" style={{ zoom: Number(zoom) || 1 }} ref={graphRef}>
          <svg className="act-graph-edges" aria-hidden="true" width={lines?.width} height={lines?.height}>{lines ? lines.paths.map((d, i) => <path key={i} d={d} />) : null}</svg>
          {graph.columns.map((col, i) => {
            const other = col.some(n => n.other);
            return (
              <div key={i} className={`act-graph-col${other ? ' act-graph-col--other' : ''}`}>
                {other ? <div className="act-graph-col-head">Other jobs</div> : null}
                {col.map(node => <GraphNode key={node.key} node={node} open={open.has(node.key)} onAct={onAct} />)}
              </div>
            );
          })}
        </div>
      </div>
      {workflow && workflow.error ? <div className="act-subtle act-graph-note">The graph follows the jobs GitHub lists: {workflow.error}</div> : null}
    </div>
  );
}

const LEVEL_WORDS: Record<string, [string, string]> = { failure: ['error', 'errors'], warning: ['warning', 'warnings'], notice: ['notice', 'notices'] };

export function Annotations({ byJob, jobs, sha = '', title = 'Annotations', onAct }: { byJob: Record<string, AnnotationEntry> | undefined; jobs: JobInfo[]; sha?: string; title?: string; onAct: OnAct }): React.ReactElement | null {
  const groups: { job: JobInfo; items: Annotation[]; more: number }[] = [];
  const counts: Record<string, number> = { failure: 0, warning: 0, notice: 0 };
  for (const job of jobs || []) {
    const entry = byJob && byJob[job.id];
    const items = Array.isArray(entry) ? entry : entry?.items;
    if (!items || !items.length) continue;
    for (const a of items) counts[a.level] = (counts[a.level] || 0) + 1;
    const total = !Array.isArray(entry) ? entry?.total : undefined;
    groups.push({ job, items, more: total && total > items.length ? total - items.length : 0 });
  }
  if (!groups.length) return null;
  const head = Object.entries(counts).filter(([, n]) => n).map(([level, n]) => `${n} ${LEVEL_WORDS[level][n === 1 ? 0 : 1]}`).join(' and ');
  const icon: Record<string, (s?: number) => React.ReactElement> = { failure: ACT_ICONS.failure, warning: ACT_ICONS.action, notice: ACT_ICONS.info };
  /* v8 ignore next -- an unknown level is refused by the count above, so the fallback is never taken */
  const iconFor = (level: string) => icon[level] || icon.notice;
  return (
    <div className="act-section act-annotations">
      <div className="act-section-head"><h3>{title}</h3><span className="act-subtle">{head}</span></div>
      {groups.map(g => (
        <div key={g.job.id} className="act-ann-group">
          {g.items.map((a, i) => (
            <div key={i} className={`act-ann act-ann--${a.level}`}>
              <span className="act-ann-icon">{iconFor(a.level)(13)}</span>
              <div className="act-ann-body">
                <div className="act-ann-title"><button type="button" className="act-link" data-act="open-job" data-id={g.job.id} onClick={onAct}>{g.job.name}</button>{a.title ? ` · ${a.title}` : ''}</div>
                <div className="act-ann-msg">{a.message}</div>
                {a.path && a.path !== '.github' ? <button type="button" className="act-link act-mono" data-act="open-annotation" data-path={a.path} data-line={a.startLine || ''} data-sha={sha} onClick={onAct}>{a.path}{a.startLine ? `#L${a.startLine}` : ''}</button> : null}
              </div>
            </div>
          ))}
          {g.more ? <div className="act-subtle">{plural(g.more, 'more annotation')} on GitHub</div> : null}
        </div>
      ))}
    </div>
  );
}

export function Artifacts({ artifacts, canWrite, now, onAct }: { artifacts: Artifact[] | undefined; canWrite: boolean; now: Date; onAct: OnAct }): React.ReactElement | null {
  if (!artifacts || !artifacts.length) return null;
  return (
    <div className="act-section act-artifacts">
      <div className="act-section-head"><h3>Artifacts</h3><span className="act-subtle">Produced during runtime</span></div>
      <div className="act-table" role="table">
        <div className="act-tr act-th" role="row"><span role="columnheader">Name</span><span role="columnheader">Size</span><span role="columnheader">Digest</span><span role="columnheader" /></div>
        {artifacts.map(a => (
          <div key={a.id} className="act-tr" role="row">
            <span role="cell"><button type="button" className="act-link" data-act="artifact-download" data-name={a.name} title={`Download ${a.name}`} onClick={onAct}>{ACT_ICONS.download(12)} {a.name}</button>{a.expiresAt ? <span className="act-subtle"> · expires {relative(a.expiresAt, now)}</span> : null}</span>
            <span role="cell">{AM.formatBytes(a.size)}</span>
            <span role="cell" className="act-mono act-digest" title={a.digest || ''}>{a.digest ? `${a.digest.slice(0, 19)}…` : '–'}</span>
            <span role="cell">{canWrite ? <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="artifact-delete" data-id={a.id} data-name={a.name} title={`Delete ${a.name}`} aria-label={`Delete ${a.name}`} onClick={onAct}>{PICONS.trash(12)}</button> : null}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Usage({ answer, now }: { answer: RunAnswer; now: Date }): React.ReactElement {
  const usage = AM.usageRows(answer.jobs || [], now.getTime());
  return (
    <div className="act-section">
      <div className="act-section-head"><h3>Usage</h3></div>
      <div className="act-table act-usage" role="table">
        <div className="act-tr act-th" role="row"><span role="columnheader">Job</span><span role="columnheader">Run time</span></div>
        {usage.rows.map(r => <div key={r.id} className="act-tr" role="row"><span role="cell"><StateIcon state={r.state} size={12} /> {r.name}</span><span role="cell">{r.ms === null ? '–' : AM.formatDuration(r.ms)}</span></div>)}
        <div className="act-tr act-tfoot" role="row"><span role="cell" /><span role="cell">{/* v8 ignore next -- @preserve a total is never negative or infinite, so it always has a duration */ AM.formatDuration(usage.total) || '0s'}</span></div>
      </div>
      <p className="act-subtle">GitHub no longer gives billable minutes through its API: this is each job's run time, from its start to its end.</p>
    </div>
  );
}

export interface RunPageProps {
  answer: RunAnswer;
  tab: string;
  canWrite: boolean;
  graphOpen: Set<string>;
  zoom: number;
  now: Date;
  onAct: OnAct;
}

/** The page of a run: the Summary, the Usage tab, or only the head for the Workflow file tab (which the tab paints). */
export function RunPage({ answer, tab, canWrite, graphOpen, zoom, now, onAct }: RunPageProps): React.ReactElement {
  const head = <RunHead answer={answer} canWrite={canWrite} onAct={onAct} />;
  if (tab === 'usage') return <>{head}<Usage answer={answer} now={now} /></>;
  if (tab === 'workflow') return head;
  return (
    <>
      {head}
      <SummaryBox answer={answer} now={now} onAct={onAct} />
      <Waits answer={answer} canWrite={canWrite} now={now} onAct={onAct} />
      <Graph answer={answer} open={graphOpen} zoom={zoom} now={now} onAct={onAct} />
      <Annotations byJob={answer.annotations} jobs={answer.jobs} sha={answer.run.sha} onAct={onAct} />
      <Artifacts artifacts={answer.artifacts} canWrite={canWrite} now={now} onAct={onAct} />
      <div className="act-section act-summaries"><span className="act-subtle">Job summaries are not in GitHub's API.</span> <button type="button" className="act-link" data-act="link-view" data-url={answer.run.url} data-title={`${answer.run.workflow} #${answer.run.number}`} onClick={onAct}>View job summaries on GitHub</button></div>
    </>
  );
}
