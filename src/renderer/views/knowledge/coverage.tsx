// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Coverage view (legacy renderKnowledgeCoverage and its html helpers in
// project-knowledge-analysis.js): index_status (verbose) and check_index_coverage, what the graph
// holds in part, could not read, or leaves out on purpose; the repositories inside the folder;
// and the other graphs of folders inside it.
import { memo, useState } from 'react';
import type { SubmitEvent, MouseEvent } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { Coverage, DirGroup, IndexGaps, KnowledgeModule, Modules } from '../../../../shared/src/knowledge-model';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';
import { fieldOf, fieldsIn, textOr } from '../../../common/unknown-values';
import { KnIcon } from './components';
import { knErrorText, useFullRedraw, viewConnected } from './explore-common';
import type { KnowledgeViewProps } from './registry';
import { knApi, knCall, knEditIgnore, knFolderStatus, knLoadStatus, knNumber, knOpenInFiles, knToastError, knViewData, withoutEndSeparators } from './state';
import type { KnInnerGraph, KnProject, KnTabState } from './state';

/** The Coverage view's data of a folder (legacy knCoverageState). */
export interface CoverageView {
  init?: boolean;
  gaps: IndexGaps | null;
  generation: string | null;
  loading: boolean;
  error: unknown;
  paths: string;
  check: { error?: unknown; model?: Coverage } | null;
  modules: Modules | null;
  modulesGeneration: string | null;
  modulesLoading: boolean;
  modulesError: unknown;
  [key: string]: unknown;
}

export function knCoverageState(s: KnTabState, folder: string): CoverageView {
  const d = knViewData(s, 'coverage', folder);
  if (!d.init) Object.assign(d, { init: true, gaps: null, generation: null, loading: false, error: null, paths: '', check: null, modules: null, modulesGeneration: null, modulesLoading: false, modulesError: null });
  return d;
}

/** "410", or "500 of 1,345 listed" when codebase-memory-mcp sent fewer rows than there are. */
export function knCountText(total: number, listed: number): string {
  return listed < total ? `${knNumber(listed)} of ${knNumber(total)} listed` : knNumber(total);
}

interface GapItem {
  path: string;
  ranges?: string | null;
  reason?: string | null;
}

function KnGapList({ title, items, total = items.length, hint = '', groups = [], onItem }: Readonly<{ title: string; items: GapItem[]; total?: number; hint?: string; groups?: { folder: string; count: number }[]; onItem: (item: GapItem) => void }>) {
  if (!total) return null;
  return (
    <div className="ws-card" data-kn-gap-card={title}>
      <div className="ws-card-h">
        <span className="ws-card-title">{title}</span>
        <span className="ws-card-meta">{`${knCountText(total, items.length)} file${total === 1 ? '' : 's'}`}</span>
      </div>
      {hint ? <div className="ws-card-text muted">{hint}</div> : null}
      {groups.length > 1 ? (
        <div className="kn-chips" title="By folder, of the files listed">
          {groups.slice(0, 16).map((g, i) => (
            <span className="kn-chip" key={i}>
              <span className="mono">{g.folder === '.' ? '(top)' : `${g.folder}/`}</span>
              <b>{knNumber(g.count)}</b>
            </span>
          ))}
        </div>
      ) : null}
      <div className="kn-results kn-gap-list">
        {items.map((g, i) => (
          <button type="button" className="kn-result" data-kn-gap={title} data-kn-i={i} key={i} onClick={() => onItem(g)}>
            <span className="kn-result-name mono">{g.path}</span>
            {g.ranges ? <span className="kn-result-meta">{`lines ${g.ranges}`}</span> : null}
            {g.reason ? <span className="kn-label kn-label--muted">{g.reason}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The left-out folders by name: ".claude" in eight places is one rule. */
function KnDirGroups({ groups }: Readonly<{ groups: DirGroup[] }>) {
  if (!groups.length) return null;
  return (
    <div className="kn-chips">
      {groups.slice(0, 40).map((g, i) => {
        const where = g.where.map((w) => (w === '.' ? '(top)' : w));
        const title = `${g.name} is left out in ${g.count} place${g.count === 1 ? '' : 's'}: ${where.slice(0, 30).join(', ')}${where.length > 30 ? ', …' : ''}`;
        return (
          <span className="kn-chip" title={title} key={i}>
            <span className="mono">{g.name}</span>
            <b>{knNumber(g.count)}</b>
          </span>
        );
      })}
    </div>
  );
}

/** What a repository's row says after where its code is: the gaps flagged in it, or the name of its own graph. */
function moduleExtra(m: KnowledgeModule): string {
  if (m.state === 'in' && m.gaps) return ` · ${knNumber(m.gaps)} gap${m.gaps === 1 ? '' : 's'} flagged`;
  return m.state === 'own' && m.graph ? ` · ${m.graph}` : '';
}

/** The repositories inside the folder, and where their code is. */
function KnModules({ d, onAttach }: Readonly<{ d: CoverageView; onAttach: (e: MouseEvent<HTMLButtonElement>, i: number) => void }>) {
  if (d.modulesError)
    return (
      <div className="ws-card">
        <div className="ws-card-h">
          <span className="ws-card-title">Repositories inside</span>
        </div>
        <div className="kn-notice-error">{knErrorText(d.modulesError)}</div>
      </div>
    );
  if (!d.modules) return d.modulesLoading ? <div className="kn-loading">Looking for repositories inside…</div> : null;
  const { modules, limited } = d.modules;
  if (!modules.length && !limited) return null;
  return (
    <div className="ws-card" data-kn-modules="">
      <div className="ws-card-h">
        <span className="ws-card-title">Repositories inside</span>
        <span className="ws-card-meta">{`${knNumber(modules.length)}${limited ? '+' : ''}`}</span>
      </div>
      <div className="ws-card-text muted">Submodules and repositories cloned inside this folder. Their code is in this graph, in a graph of their own (a folder of the project), or in none when this folder's rules leave them out: attach one of those to read it.</div>
      <div className="kn-results kn-gap-list">
        {modules.map((m, i) => {
          const state = KnowledgeModel.MODULE_STATE_TEXT[m.state];
          const extra = moduleExtra(m);
          return (
            <div className={`kn-result kn-result--static kn-module kn-module--${m.state}`} key={i}>
              <span className="kn-result-name mono" title={m.path}>
                {m.rel}
              </span>
              <span className="kn-label kn-label--muted">{KnowledgeModel.MODULE_KIND_TEXT[m.kind]}</span>
              <span className={`kn-result-meta${m.state === 'out' ? ' kn-error-text' : ''}`}>{state + extra}</span>
              {m.state === 'out' && !m.attached ? (
                <button type="button" className="ws-ghost ws-ghost--sm" data-kn-module-attach={i} title="Attach it to the project: it gets a graph of its own" onClick={(e) => onAttach(e, i)}>
                  <KnIcon name="plus" size={11} />
                  <span>Attach</span>
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {limited ? <div className="ws-card-text muted">The search stopped early (a very large folder): repositories deeper down may be missing from the list.</div> : null}
    </div>
  );
}

/** Other CBM graphs of folders inside this one (made by a session that started in a subfolder): its files are here already. */
function KnInnerGraphs({ inner, onDelete }: Readonly<{ inner: KnInnerGraph[]; onDelete: (e: MouseEvent<HTMLButtonElement>, graph: KnInnerGraph) => void }>) {
  if (!inner.length) return null;
  return (
    <div className="ws-card" data-kn-inner="">
      <div className="ws-card-h">
        <span className="ws-card-title">Other graphs inside this folder</span>
        <span className="ws-card-meta">{knNumber(inner.length)}</span>
      </div>
      <div className="ws-card-text muted">codebase-memory-mcp made these when an agent's session started in a subfolder. Their files are in this folder's graph already, so they only repeat it.</div>
      <div className="kn-results kn-gap-list">
        {inner.map((g, i) => (
          <div className="kn-result kn-result--static" key={i}>
            <span className="kn-result-name mono">{g.rel}</span>
            <span className="kn-result-meta mono">{g.name}</span>
            <button type="button" className="ws-link-danger" data-kn-inner-delete={i} onClick={(e) => onDelete(e, g)}>
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The answer of check_index_coverage as a table. */
function KnCheck({ c }: Readonly<{ c: NonNullable<CoverageView['check']> }>) {
  if (c.error) return <div className="kn-notice-error">{knErrorText(c.error)}</div>;
  const model = present(c.model, 'coverage answer');
  return (
    <div className="kn-table-wrap">
      <table className="kn-table">
        <thead>
          <tr>
            <th>file or folder</th>
            <th>status</th>
            <th>freshness</th>
            <th>what to do</th>
          </tr>
        </thead>
        <tbody>
          {model.paths.map((p, i) => (
            <tr key={`p${i}`}>
              <td>{p.path}</td>
              <td>{p.status || ''}</td>
              <td>{p.freshness || ''}</td>
              <td>{(p.action || '').replace(/_/g, ' ')}</td>
            </tr>
          ))}
          {model.scopes.map((sc, i) => (
            <tr key={`s${i}`}>
              <td>{`${textOr(fieldOf(sc, 'scope') || fieldOf(sc, 'requested_scope'))}/`}</td>
              <td>{textOr(fieldOf(sc, 'status'))}</td>
              <td></td>
              <td>{`${knNumber(fieldOf(sc, 'total') || 0)} gap${Number(fieldOf(sc, 'total')) === 1 ? '' : 's'}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What the two reads of the page need: the folder they read, where they keep the answer, and the page to draw. */
interface CoverageLoad {
  project: KnProject;
  folder: string;
  d: CoverageView;
  generation: string;
  drawAgain: () => void;
  connected: () => boolean;
}

/**
 * Read the index's gaps if the page has not, or again when the graph was read anew since (legacy: at
 * each draw of the view, before its markup).
 */
function startGapsLoad({ project, folder, d, generation, drawAgain, connected }: CoverageLoad): void {
  if ((!d.gaps && !d.loading && !d.error) || (d.generation !== generation && !d.loading)) {
    d.loading = true;
    d.generation = generation;
    // 'full': every row CBM keeps (up to 500 of each list); 'summary' would give five.
    void knCall('knowledgeQuery', project.id, folder, 'index_status', { verbose: true, diagnostics: 'full' }).then((r) => {
      const failed = maybe(r)?.error;
      d.loading = false;
      d.error = failed || null;
      d.gaps = failed ? null : KnowledgeModel.indexGaps(r);
      if (connected()) drawAgain();
    });
  }
}

/** The repositories inside the folder, read the same way. */
function startModulesLoad({ project, folder, d, generation, drawAgain, connected }: CoverageLoad): void {
  if (knApi().knowledgeModules && ((!d.modules && !d.modulesLoading && !d.modulesError) || (d.modulesGeneration !== generation && !d.modulesLoading))) {
    d.modulesLoading = true;
    d.modulesGeneration = generation;
    void knCall('knowledgeModules', project.id, folder).then((r) => {
      const failed = maybe(r)?.error;
      d.modulesLoading = false;
      d.modulesError = failed || null;
      d.modules = failed ? null : KnowledgeModel.modulesModel(r);
      if (connected()) drawAgain();
    });
  }
}

/** What the page's actions work on. */
interface CoveragePage {
  project: KnProject;
  folder: string;
  d: CoverageView;
  state: KnTabState;
  hostRef: KnowledgeViewProps['hostRef'];
  full: () => void;
}

/** The arguments of check_index_coverage for what was typed: files, and folders (ending in /). Null when nothing was. */
function coverageArgs(typed: string): Record<string, unknown> | null {
  const items = typed
    .split(/[,\n]/)
    .map((p) => p.trim())
    .filter(Boolean);
  const paths = items.filter((p) => !/[\\/]$/.test(p)).slice(0, 128);
  const scopes = items
    .filter((p) => /[\\/]$/.test(p))
    .map(withoutEndSeparators)
    .filter(Boolean)
    .slice(0, 32);
  if (!paths.length && !scopes.length) return null;
  const args: Record<string, unknown> = {};
  if (paths.length) args.paths = paths;
  if (scopes.length) args.scopes = scopes;
  return args;
}

async function checkCoverage({ project, folder, d, hostRef, full }: CoveragePage): Promise<void> {
  const field = hostRef.current?.querySelector<HTMLInputElement>('[data-kn-field="paths"]');
  d.paths = field?.value ?? '';
  const args = coverageArgs(d.paths);
  if (!args) return;
  const r = await knCall('knowledgeQuery', project.id, folder, 'check_index_coverage', args);
  const failed = maybe(r)?.error;
  d.check = failed ? { error: failed } : { model: KnowledgeModel.coverageModel(r) };
  if (viewConnected(hostRef)) full();
}

async function attachModule({ project, d, state: s, hostRef, full }: CoveragePage, btn: HTMLButtonElement, i: number): Promise<void> {
  const m = d.modules?.modules[i];
  if (!m) return;
  btn.disabled = true;
  const r = await window.api.attachProjectFolder(project.id, { path: m.path, mode: 'in-place' });
  if (knToastError(fieldsIn(r))) {
    btn.disabled = false;
    return;
  }
  d.modules = null;
  s.stale = true;
  await knLoadStatus(project);
  if (viewConnected(hostRef)) full();
}

async function deleteInnerGraph({ project, folder, state: s, hostRef, full }: CoveragePage, btn: HTMLButtonElement, inner: KnInnerGraph): Promise<void> {
  btn.disabled = true;
  const r = await knCall('knowledgeDeleteInnerGraph', project.id, folder, inner.name);
  if (knToastError(r)) {
    btn.disabled = false;
    return;
  }
  s.stale = true;
  await knLoadStatus(project);
  if (viewConnected(hostRef)) full();
}

/** What the graph leaves out on purpose: the folders by name, the reasons, then each folder and file. */
function LeftOut({ project, folder, g }: Readonly<{ project: KnProject; folder: string; g: IndexGaps }>) {
  return (
    <div className="ws-card" data-kn-left-out="">
      <div className="ws-card-h">
        <span className="ws-card-title">Left out on purpose</span>
        <span className="ws-card-meta">{`${knCountText(g.counts.notIndexed, g.listed.notIndexed)} files · ${knCountText(g.counts.notIndexedDirs, g.listed.notIndexedDirs)} folders`}</span>
        <span className="kn-spacer" />
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          data-kn-act="ignore"
          onClick={() => {
            void knEditIgnore(project, folder);
          }}
        >
          <KnIcon name="file" size={11} />
          <span>Ignore rules</span>
        </button>
      </div>
      <div className="ws-card-text muted">The same rule leaves a folder out wherever it is: the folders are counted by name.</div>
      <KnDirGroups groups={g.dirsByName} />
      {g.reasons.length ? (
        <div className="kn-chips" title="Why, for the files listed">
          {g.reasons.map((r, i) => (
            <span className="kn-chip" key={i}>
              <span>{r.reason}</span>
              <b>{knNumber(r.count)}</b>
            </span>
          ))}
        </div>
      ) : null}
      <details className="kn-outline kn-gap-details">
        <summary>The folders</summary>
        <div className="ws-card-text muted mono">{g.notIndexedDirs.join(' · ')}</div>
      </details>
      <details className="kn-outline kn-gap-details">
        <summary>The files</summary>
        <div className="kn-results kn-gap-list">
          {g.notIndexed.slice(0, 500).map((f, i) => (
            <div className="kn-result kn-result--static" key={i}>
              <span className="kn-result-name mono">{f.path}</span>
              {f.reason ? <span className="kn-label kn-label--muted">{f.reason}</span> : null}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

/** What the graph is missing of the folder: read in part, not read, skipped and left out on purpose. */
function CoverageGaps({ project, folder, d }: Readonly<{ project: KnProject; folder: string; d: CoverageView }>) {
  if (d.error) return <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  const g = d.gaps;
  if (!g) return <div className="kn-loading">Reading the index…</div>;
  const onGap = (item: GapItem) => {
    const first = item.ranges ? Number(item.ranges.split(/[-,]/)[0]) : null;
    void knOpenInFiles(project, folder, item.path, first);
  };
  return (
    <>
      {g.note ? (
        <details className="kn-outline">
          <summary>How to read these lists</summary>
          <div className="ws-help">{g.note}</div>
        </details>
      ) : null}
      {g.truncated ? <div className="ws-card-text muted kn-truncated">codebase-memory-mcp lists at most 500 rows of each list; the counts are whole. Check a file or a folder above for its own gaps.</div> : null}
      <KnGapList
        title="Read in part"
        items={g.partial}
        total={g.counts.partial}
        groups={g.partialByFolder}
        onItem={onGap}
        hint="These files are in the graph, but codebase-memory-mcp's parser could not read the lines shown: what is on them may be missing from the graph. Read those lines in the file. This is a limit of the parser, not a cut made by Axiboard."
      />
      <KnGapList title="Could not read" items={g.unusable} total={g.counts.unusable} onItem={onGap} hint="The parser could not use these files: none of their code is in the graph. Read them directly." />
      <KnGapList title="Skipped" items={g.skipped} total={g.counts.skipped} onItem={onGap} />
      <LeftOut project={project} folder={folder} g={g} />
      {!g.counts.partial && !g.counts.unusable && !g.counts.skipped ? <div className="kn-empty">Every source file was read whole. (A clean index means no recorded gap, not proof that nothing is missing.)</div> : null}
    </>
  );
}

const CoveragePageView = memo(function CoveragePageView({ project, folder, state: s, hostRef, full }: KnowledgeViewProps & { full: (sync?: boolean) => void }) {
  const d = knCoverageState(s, folder);
  const fstatus = knFolderStatus(s, folder);
  const generation = fstatus?.index?.indexed_at || '';
  // Starting the reads is idempotent (they say so in the data): a second draw of the same page starts nothing.
  const load: CoverageLoad = { project, folder, d, generation, drawAgain: full, connected: () => viewConnected(hostRef) };
  startGapsLoad(load);
  startModulesLoad(load);
  // What the page was written from: the markup of one draw does not follow the data after it.
  const [init] = useState(() => ({ paths: d.paths }));

  const page: CoveragePage = { project, folder, d, state: s, hostRef, full };
  const onCheck = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    void checkCoverage(page);
  };
  return (
    <div className="kn-page">
      <div className="kn-section-title">Check files</div>
      <form className="kn-search-bar" data-kn-form="" onSubmit={onCheck}>
        <input type="text" className="ws-input mono kn-search-input" data-kn-field="paths" defaultValue={init.paths} placeholder="files or folders (ending in /), separated by commas, e.g. src/app.ts, src/routes/" spellCheck={false} aria-label="Paths" />
        <button type="submit" className="ws-btn">
          <KnIcon name="check" size={12} />
          <span>Check</span>
        </button>
      </form>
      {d.check ? <KnCheck c={d.check} /> : null}
      <div className="kn-section-title">What the graph is missing</div>
      <KnInnerGraphs
        inner={fstatus?.inner || []}
        onDelete={(e, graph) => {
          void deleteInnerGraph(page, e.currentTarget, graph);
        }}
      />
      <KnModules
        d={d}
        onAttach={(e, i) => {
          void attachModule(page, e.currentTarget, i);
        }}
      />
      <CoverageGaps project={project} folder={folder} d={d} />
    </div>
  );
});

export function KnowledgeCoverage(props: Readonly<KnowledgeViewProps>) {
  const [gen, full] = useFullRedraw();
  return <CoveragePageView key={gen} {...props} full={full} />;
}
