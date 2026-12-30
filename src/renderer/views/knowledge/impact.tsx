// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Impact view (legacy renderKnowledgeImpact, knImpactResultHtml in
// project-knowledge-analysis.js): detect_changes, what a change touches and what depends on it.
import { memo, useState } from 'react';
import type { SubmitEvent } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { Impact, TestImpact } from '../../../../shared/src/knowledge-model';
import { maybe } from '../../../common/maybe';
import { AskAgentButton, knAskAgent } from './agents';
import { KnIcon } from './components';
import { KnOpt, knErrorText, knField, useFullRedraw, useOnceAfterDraw, viewConnected } from './explore-common';
import { knOpenSymbolPanel } from './explore-state';
import type { KnowledgeViewProps } from './registry';
import { knCall, knImpactState, knNumber, knOpenInFiles, knViewData } from './state';
import type { KnProject } from './state';

type ImpactResult = Impact | { tests: TestImpact };

/** The Impact view's data of a folder (tab-data.ts's KnImpactData, with its fields typed). */
export interface ImpactView {
  init?: boolean;
  against: string;
  ref: string;
  scope: string;
  depth: number;
  fixpoint: boolean;
  result: ImpactResult | null;
  loading: boolean;
  error: unknown;
  autorun?: boolean;
}

export function knImpact(s: Parameters<typeof knImpactState>[0], folder: string): ImpactView {
  knImpactState(s, folder); // its first values
  return knViewData(s, 'impact', folder);
}

export function knImpactArgs(d: Pick<ImpactView, 'scope' | 'depth' | 'fixpoint' | 'against' | 'ref'>, cursor?: string | null): Record<string, unknown> {
  const args: Record<string, unknown> = { scope: d.scope, direction: 'inbound', depth: Math.max(1, Math.min(8, d.depth || 2)), via: true, limit: 100, changed_limit: 100 };
  if (d.fixpoint) args.fixpoint = true;
  if (d.against === 'uncommitted') args.since = 'HEAD';
  else if (d.against === 'since' && d.ref.trim()) args.since = d.ref.trim();
  else if (d.against === 'branch' && d.ref.trim()) args.base_branch = d.ref.trim();
  if (cursor) args.impact_cursor = cursor;
  return args;
}

const isPage = (r: ImpactResult): r is Impact => !('tests' in r);

/** The page of dependents shown, when what is shown is one. */
const shownPage = (r: ImpactResult | null): Impact | null => (r && isPage(r) ? r : null);

/** What detect_changes answered, its dependents after those of the page before it, when there is one. */
function impactAfter(prev: Impact | null, answer: unknown): Impact {
  const page = KnowledgeModel.impactModel(answer);
  return prev?.impacted ? { ...page, impacted: prev.impacted.concat(page.impacted) } : page;
}

export async function knRunImpact(project: KnProject, folder: string, d: ImpactView, { more = false }: { more?: boolean } = {}): Promise<void> {
  d.loading = true;
  d.error = null;
  // The page the answer goes after: only the next page has one.
  const prev = more ? shownPage(d.result) : null;
  const r = await knCall('knowledgeQuery', project.id, folder, 'detect_changes', knImpactArgs(d, prev?.impactedCursor));
  d.loading = false;
  const failed = maybe(r)?.error;
  if (failed) {
    d.error = failed;
    return;
  }
  d.result = d.scope === 'tests' ? { tests: KnowledgeModel.testImpactModel(r) } : impactAfter(prev, r);
}

/** Which tests the change asks to run (codebase-memory-mcp's tests scope). */
function TestsCard({ t }: Readonly<{ t: TestImpact }>) {
  const decision = t.decision ? `Decision: ${t.decision}` : 'No decision';
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Tests to run</span>
        <span className="ws-card-meta">experimental in codebase-memory-mcp</span>
      </div>
      <div className="ws-card-text">{`${decision} · ${knNumber(t.suites)} suites · ${knNumber(t.tests)} tests`}</div>
      {t.runAllReasons.length ? <div className="ws-card-text">{`Run everything because: ${t.runAllReasons.join('; ')}`}</div> : null}
      {t.warnings.map((w, i) => (
        <div className="ws-card-text muted" key={i}>
          {w}
        </div>
      ))}
      <div className="ws-card-text muted">CBM picks single tests only for the C and C++ harnesses it supports; elsewhere it says whether a change needs the tests at all.</div>
    </div>
  );
}

/** The files of the change, each opening in the Files tab. */
function ChangedFiles({ project, folder, files }: Readonly<{ project: KnProject; folder: string; files: Impact['changedFiles'] }>) {
  return (
    <div className="ws-card kn-impact-files">
      <div className="ws-card-h">
        <span className="ws-card-title">Changed files</span>
      </div>
      <div className="kn-results">
        {files.length ? (
          files.map((f, i) => (
            <button
              type="button"
              className="kn-result"
              data-kn-file={i}
              key={i}
              onClick={() => {
                void knOpenInFiles(project, folder, f);
              }}
            >
              <span className="kn-result-name mono">{f}</span>
            </button>
          ))
        ) : (
          <div className="kn-empty">No changed files.</div>
        )}
      </div>
    </div>
  );
}

/** How a dependent symbol is reached: through which symbol, and by what kind of link when it is not a call. */
function viaText(name: string, edge: string | null): string {
  const kind = edge && edge !== 'CALLS' ? ` (${edge})` : '';
  return `via ${name}${kind}`;
}

/** The symbols that depend on the changed ones, and the modules they sit in. */
function Dependents({ project, folder, r, run }: Readonly<{ project: KnProject; folder: string; r: Impact; run: (opts?: { more?: boolean }) => Promise<void> }>) {
  return (
    <div className="ws-card kn-impact-reach">
      <div className="ws-card-h">
        <span className="ws-card-title">What depends on them</span>
        <span className="ws-card-meta">by steps from the change</span>
      </div>
      {r.modules.length ? (
        <div className="kn-chips">
          {r.modules.map((m, i) => (
            <span className="kn-chip" key={i}>
              <span>{m.module}</span>
              <b>{knNumber(m.count)}</b>
            </span>
          ))}
        </div>
      ) : null}
      <div className="kn-results">
        {r.impacted.length ? (
          r.impacted.map((item, i) => (
            <button type="button" className="kn-result" data-kn-impact={i} title={item.qn} key={i} onClick={() => knOpenSymbolPanel(project, folder, item.qn)}>
              <span className="kn-hop">{item.hop || ''}</span>
              <span className="kn-result-name">{item.name}</span>
              {item.label ? <span className="kn-label">{item.label}</span> : null}
              {item.viaName ? <span className="kn-result-meta">{viaText(item.viaName, item.viaEdge)}</span> : null}
              <span className="kn-result-where">{item.file || ''}</span>
            </button>
          ))
        ) : (
          <div className="kn-empty">Nothing calls the changed symbols.</div>
        )}
      </div>
      {r.impactedCursor ? (
        <button
          type="button"
          className="ws-ghost ws-ghost--sm kn-more"
          data-kn-act="more"
          onClick={() => {
            void run({ more: true });
          }}
        >
          More
        </button>
      ) : null}
    </div>
  );
}

/** What the change found (legacy knImpactResultHtml). */
export function ImpactResultView({ project, folder, d, run }: Readonly<{ project: KnProject; folder: string; d: ImpactView; run: (opts?: { more?: boolean }) => Promise<void> }>) {
  if (d.error) return <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  if (d.loading && !d.result) return <div className="kn-loading">Reading the change…</div>;
  const r = d.result;
  if (!r) return <div className="kn-empty">See what a change touches before it lands: the symbols it edits, everything that calls them, step by step, and the modules they sit in. Pick what to compare with, then Analyse.</div>;
  if (!isPage(r)) return <TestsCard t={r.tests} />;
  const against = r.base ? ` against ${r.base}` : '';
  return (
    <>
      <div className="kn-results-meta">{`${knNumber(r.changedTotal)} file${r.changedTotal === 1 ? '' : 's'} changed${against} · ${knNumber(r.seeds)} symbol${r.seeds === 1 ? '' : 's'} in them · ${knNumber(r.impactedTotal)} reached`}</div>
      <div className="kn-impact-grid">
        <ChangedFiles project={project} folder={folder} files={r.changedFiles} />
        <Dependents project={project} folder={folder} r={r} run={run} />
      </div>
    </>
  );
}

const AGAINST: [string, string][] = [
  ['uncommitted', 'Uncommitted changes'],
  ['branch', 'This branch against its base'],
  ['since', 'Since a commit or tag'],
];
const SCOPES: [string, string][] = [
  ['impact', 'Impact'],
  ['files', 'Files only'],
  ['tests', 'Tests'],
];

/** What the form holds, into the data. */
function readImpactForm(hostRef: KnowledgeViewProps['hostRef'], d: ImpactView): void {
  d.against = knField(hostRef, 'against')?.value ?? d.against;
  const ref = knField(hostRef, 'ref');
  if (ref) d.ref = ref.value;
  d.depth = Number(knField(hostRef, 'depth')?.value) || 2;
  d.fixpoint = !!knField(hostRef, 'fixpoint')?.checked;
}

interface ImpactFormProps {
  /** The data as the page was written from it. */
  init: Pick<ImpactView, 'against' | 'ref' | 'scope' | 'depth' | 'fixpoint'>;
  onSubmit: (e: SubmitEvent<HTMLFormElement>) => void;
  onAgainst: () => void;
  pickScope: (scope: string) => () => void;
  onAsk: () => void;
}

/** What to compare with, what to show and how far, Analyse, and Ask an agent. */
function ImpactForm({ init, onSubmit, onAgainst, pickScope, onAsk }: Readonly<ImpactFormProps>) {
  const refPlaceholder = init.against === 'branch' ? "base branch (empty: main, master or origin's)" : 'commit, tag or ref';
  return (
    <form className="kn-search-bar" data-kn-form="" onSubmit={onSubmit}>
      <select className="ws-select" data-kn-field="against" aria-label="Compare with" onChange={onAgainst}>
        {AGAINST.map(([v, l]) => (
          <KnOpt key={v} value={v} label={l} selected={v === init.against} />
        ))}
      </select>
      {init.against !== 'uncommitted' ? <input type="text" className="ws-input mono kn-search-input" data-kn-field="ref" defaultValue={init.ref} placeholder={refPlaceholder} spellCheck={false} aria-label="Reference" /> : null}
      <div className="kn-seg" role="tablist" aria-label="Show">
        {SCOPES.map(([v, l]) => (
          <button type="button" className={`kn-seg-btn${init.scope === v ? ' active' : ''}`} data-kn-scope={v} key={v} onClick={pickScope(v)}>
            {l}
          </button>
        ))}
      </div>
      <label className="ws-check">
        Steps <input type="number" className="ws-input kn-num" min={1} max={8} data-kn-field="depth" defaultValue={init.depth} />
      </label>
      <label className="ws-check" title="Follow callers until nothing new is reached">
        <input type="checkbox" data-kn-field="fixpoint" defaultChecked={init.fixpoint} />
        To the end
      </label>
      <button type="submit" className="ws-btn ws-btn--primary">
        <KnIcon name="play" size={12} />
        <span>Analyse</span>
      </button>
      <span className="kn-spacer" />
      <AskAgentButton kind="review" onClick={onAsk} />
    </form>
  );
}

const ImpactPageView = memo(function ImpactPageView({ project, folder, state: s, hostRef, full }: KnowledgeViewProps & { full: (sync?: boolean) => void }) {
  const d = knImpact(s, folder);
  // What the form was written from: the markup of one draw does not follow the data after it.
  const [init] = useState(() => ({ against: d.against, ref: d.ref, scope: d.scope, depth: d.depth || 2, fixpoint: d.fixpoint }));

  const run = async (opts?: { more?: boolean }): Promise<void> => {
    readImpactForm(hostRef, d);
    const pending = knRunImpact(project, folder, d, opts);
    full();
    await pending;
    if (viewConnected(hostRef)) full();
  };
  const onSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    void run();
  };
  const pickScope = (scope: string) => () => {
    readImpactForm(hostRef, d);
    d.scope = scope;
    d.result = null;
    void run();
  };
  const onAgainst = () => {
    readImpactForm(hostRef, d);
    full(true);
  };
  const onAsk = () => knAskAgent(project, folder, 'review', { change: d.against === 'uncommitted' ? 'the uncommitted changes' : d.ref.trim() || 'this branch', base_branch: d.against === 'branch' ? d.ref.trim() : '' });

  useOnceAfterDraw(() => {
    if (d.autorun) {
      d.autorun = false;
      void run();
    }
  });

  return (
    <div className="kn-page">
      <ImpactForm init={init} onSubmit={onSubmit} onAgainst={onAgainst} pickScope={pickScope} onAsk={onAsk} />
      <div data-kn-impact-body="">
        <ImpactResultView project={project} folder={folder} d={d} run={run} />
      </div>
    </div>
  );
});

export function KnowledgeImpact(props: Readonly<KnowledgeViewProps>) {
  const [gen, full] = useFullRedraw();
  return <ImpactPageView key={gen} {...props} full={full} />;
}
