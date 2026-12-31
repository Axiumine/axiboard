// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview of the Node Knowledge tab (legacy renderKnowledgeOverview, knFolderCardHtml,
// knArchitectureHtml, knSchemaHtml, knLoadOverview): a card per folder, the architecture of
// the folder shown, its schema and, on request, its call cycles.
import { Fragment, useLayoutEffect } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { Architecture, IndexSummary, Schema } from '../../../../shared/src/knowledge-model';
import { maybe } from '../../../common/maybe';
import { textOr } from '../../../common/unknown-values';
import { pathBasename } from '../worktrees/worktrees-list';
import { AskAgentButton, knAskAgent } from './agents';
import { KnBars, KnBusy, KnIcon, KnProjectTag, KnTable, KnWorktreeTag } from './components';
import type { KnowledgeViewProps } from './registry';
import { knCall, knFolder, knFolderLabel, knFolders, knFolderStatus, knIndex, knNumber, knOpenInFiles, knShowSymbol, knViewData, knVisible, renderKnowledgeTab } from './state';
import type { KnFolderRow, KnFolderStatus, KnProject, KnTabState } from './state';

/** The Overview's data of a folder. */
export interface KnOverviewData {
  loading?: boolean;
  generation?: string;
  error?: unknown;
  arch?: Architecture | null;
  schema?: Schema | null;
  cycles?: { cycles: { members: string[] }[]; cyclesTotal: number | null };
  cyclesLoading?: boolean;
}

const KN_ARCH_HINTS: Record<string, string> = {
  languages: 'Files per language',
  packages: 'Packages by size, with the calls into and out of them',
  entry_points: 'Where the program starts',
  hotspots: 'The most called code: a change here reaches far',
  routes: 'HTTP routes and their handlers',
  layers: 'How the code splits into layers',
  boundaries: 'Calls between packages',
  clusters: 'Groups of code that call each other most',
};

/** What the architecture and the schema of a folder hold, asked of CBM (legacy knLoadOverview). */
export async function knLoadOverview(project: KnProject, folder: string, data: KnOverviewData, generation: string): Promise<void> {
  data.loading = true;
  data.generation = generation;
  const [arch, schema] = await Promise.all([knCall('knowledgeQuery', project.id, folder, 'get_architecture', { aspects: ['overview'] }), knCall('knowledgeQuery', project.id, folder, 'get_graph_schema', { limit: 100 })]);
  data.loading = false;
  const noArch = maybe(arch)?.error;
  const noSchema = maybe(schema)?.error;
  data.error = noArch || noSchema || null;
  data.arch = noArch ? null : KnowledgeModel.architectureModel(arch);
  data.schema = noSchema ? null : KnowledgeModel.schemaModel(schema);
}

interface FolderCardHeadProps {
  f: KnFolderRow;
  status: KnFolderStatus;
  /** Its graph is being read: no button. */
  busy: boolean;
  /** It has a graph: Refresh rather than Index. */
  indexed: boolean;
  onIndex: (e: MouseEvent<HTMLButtonElement>) => void;
}

/** The card's first row: the folder's name and tags, the graph's name when it differs, and Index or Refresh. */
function FolderCardHead({ f, status, busy, indexed, onIndex }: Readonly<FolderCardHeadProps>) {
  return (
    <div className="ws-card-h">
      <KnIcon name="folder" size={13} />
      <span className="ws-card-title" title={f.path}>
        {knFolderLabel(f)}
      </span>
      <KnWorktreeTag folder={f} />
      <KnProjectTag folder={f} />
      {status.name && status.name !== pathBasename(f.path) ? (
        <span className="ws-card-meta mono" title="The name codebase-memory-mcp knows it by">
          {status.name}
        </span>
      ) : null}
      <span className="kn-spacer" />
      {busy ? null : (
        <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="index-folder" title={indexed ? 'Read the folder again (only what changed)' : 'Build its code graph'} onClick={onIndex}>
          <KnIcon name={indexed ? 'refresh' : 'play'} size={11} />
          <span>{indexed ? 'Refresh' : 'Index'}</span>
        </button>
      )}
    </div>
  );
}

/** The summary of a folder's graph, when it has one. */
function summaryOf(status: KnFolderStatus): IndexSummary | null {
  return status.indexed && status.index ? KnowledgeModel.indexSummary(status.index) : null;
}

/** What was left out of a graph or read in part, in one line: empty when nothing was. */
function gapLine(gaps: IndexSummary['gaps'] | undefined): string {
  if (!gaps) return '';
  const files = gaps.files ? `${knNumber(gaps.files)} files left out` : '';
  const between = gaps.files ? ' · ' : '';
  const partial = gaps.partial ? `${between}${knNumber(gaps.partial)} read in part` : '';
  const unusable = gaps.unusable ? ` · ${knNumber(gaps.unusable)} unreadable` : '';
  return `${files}${partial}${unusable}`;
}

/** What the last link across repositories found, when one ran. */
function crossLine(cross: IndexSummary['crossRepo'] | undefined): string {
  if (!cross || cross.status !== 'ran') return '';
  const targets = cross.targets.length ? cross.targets.join(', ') : 'nothing';
  return `Linked with ${targets} · ${knNumber(cross.edges)} cross-repo calls`;
}

/** What is said of the other graphs of folders inside this one: empty when there are none. */
function innerLine(inner: KnFolderStatus['inner']): string {
  const count = inner?.length;
  if (!count) return '';
  return `${knNumber(count)} other graph${count === 1 ? '' : 's'} of folders inside it repeat${count === 1 ? 's' : ''} part of this one`;
}

/** The size of a graph, and when it was read. */
function graphSize(sum: IndexSummary): string {
  const when = sum.indexedAt ? ` · indexed ${KnowledgeModel.ago(sum.indexedAt)}` : '';
  return `${knNumber(sum.nodes)} nodes · ${knNumber(sum.edges)} links${when}`;
}

/** The card's line: the job under way, the size of the graph, why its reading failed, or that it has none. */
function folderLine(job: KnFolderStatus['job'], sum: IndexSummary | null): ReactNode {
  let line: ReactNode;
  if (job && KnowledgeModel.jobActive(job))
    line = (
      <>
        <KnBusy />
        {KnowledgeModel.jobText(job)}
      </>
    );
  else if (sum) line = graphSize(sum);
  else if (job?.state === 'failed') line = <span className="kn-error-text">{KnowledgeModel.jobText(job)}</span>;
  else line = 'Not indexed';
  return line;
}

/** A folder's card: its graph's size, when it was read, what was left out. */
export function KnFolderCard({ project, s, f, body }: Readonly<{ project: KnProject; s: KnTabState; f: KnFolderRow; body: HTMLElement }>) {
  const status: KnFolderStatus = knFolderStatus(s, f.path) || { path: f.path };
  const job = status.job;
  const busy = !!job && KnowledgeModel.jobActive(job);
  const sum = summaryOf(status);
  const gapText = gapLine(sum?.gaps);
  const crossText = crossLine(sum?.crossRepo);
  const innerText = innerLine(status.inner);
  const current = f.path === knFolder(project, s);
  const onIndex = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    void knIndex(project, f.path, body);
  };
  const onCard = () => {
    if (f.path !== knFolder(project, s)) {
      s.folder = f.path;
      renderKnowledgeTab(project, body);
    }
  };
  return (
    <div className={`ws-card kn-folder-card${current ? ' kn-folder-card--current' : ''}`} data-kn-folder={f.path} onClick={onCard}>
      <FolderCardHead f={f} status={status} busy={busy} indexed={!!sum} onIndex={onIndex} />
      <div className="ws-card-text kn-folder-line">{folderLine(job, sum)}</div>
      {crossText ? <div className="ws-card-text muted">{crossText}</div> : null}
      {gapText ? (
        <div className="ws-card-text muted" title="See the Coverage view">
          {gapText}
        </div>
      ) : null}
      {innerText ? (
        <div className="ws-card-text muted" title="See the Coverage view">
          {innerText}
        </div>
      ) : null}
    </div>
  );
}

/** The cards of the architecture, one per section (legacy knArchitectureHtml). */
function KnArchitecture({ project, folder, arch }: Readonly<{ project: KnProject; folder: string; arch: Architecture }>) {
  const rowClick = (rows: Record<string, unknown>[]) => (_row: Record<string, unknown>, i: number) => {
    const row = rows[i] as { qn?: string; file?: string } | undefined;
    if (row?.qn) knShowSymbol(project, folder, row.qn);
    else if (row?.file) void knOpenInFiles(project, folder, row.file);
  };
  return (
    <>
      {arch.sections
        .filter((sec) => sec.id !== 'node_labels' && sec.id !== 'edge_types')
        .map((sec) => {
          let content: ReactNode;
          if (sec.id === 'languages') content = <KnBars rows={sec.rows} labelKey="language" valueKey="files" />;
          else if (sec.id === 'clusters') content = <KnTable columns={['label', 'members', 'top_nodes']} rows={sec.rows} max={20} />;
          else if (sec.id === 'entry_points') content = <KnTable columns={['qn', 'file']} rows={sec.rows} qnColumn="qn" max={30} onRow={rowClick(sec.rows)} />;
          else if (sec.id === 'hotspots') content = <KnTable columns={['qn', 'fan_in']} rows={sec.rows} qnColumn="qn" max={30} onRow={rowClick(sec.rows)} />;
          else content = <KnTable columns={sec.columns} rows={sec.rows} max={30} />;
          return (
            <div className="ws-card kn-arch-card" data-kn-section={sec.id} key={sec.id}>
              <div className="ws-card-h">
                <span className="ws-card-title">{sec.title}</span>
                <span className="ws-card-meta">{KN_ARCH_HINTS[sec.id]}</span>
              </div>
              {content}
            </div>
          );
        })}
    </>
  );
}

function KnSchema({ schema }: Readonly<{ schema: Schema }>) {
  return (
    <div className="ws-card kn-arch-card kn-arch-card--wide">
      <div className="ws-card-h">
        <span className="ws-card-title">What the graph holds</span>
        <span className="ws-card-meta">Kinds of nodes and links; the Query view asks about them in Cypher</span>
      </div>
      <div className="kn-chips">
        {schema.labels.map((x) => (
          <span className="kn-chip" key={x.label}>
            <span>{x.label}</span>
            <b>{knNumber(x.count)}</b>
          </span>
        ))}
      </div>
      <div className="kn-chips kn-chips--edges">
        {schema.edges.map((x) => (
          <span className="kn-chip" key={x.type}>
            <span>{x.type}</span>
            <b>{knNumber(x.count)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function KnCycles({ project, folder, cycles }: Readonly<{ project: KnProject; folder: string; cycles: NonNullable<KnOverviewData['cycles']> }>) {
  return (
    <div className="ws-card kn-arch-card kn-arch-card--wide">
      <div className="ws-card-h">
        <span className="ws-card-title">Call cycles</span>
        <span className="ws-card-meta">{cycles.cyclesTotal == null ? '' : `${knNumber(cycles.cyclesTotal)} found`}</span>
      </div>
      {cycles.cycles.length ? (
        <div className="kn-cycles">
          {cycles.cycles.slice(0, 40).map((c, i) => (
            <div className="kn-cycle" key={i}>
              {c.members.map((m, j) => (
                <Fragment key={j}>
                  {j ? <span className="kn-arrow">→</span> : null}
                  <button type="button" className="kn-sym-link" data-kn-qn={m} title={m} onClick={() => knShowSymbol(project, folder, m)}>
                    {KnowledgeModel.shortName(m)}
                  </button>
                </Fragment>
              ))}
              <span className="kn-arrow">↺</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="ws-card-text muted">No functions call each other in a circle.</div>
      )}
    </div>
  );
}

/** Ask CBM for the call cycles of the folder, and draw the Overview before and after. */
async function findCycles(project: KnProject, folder: string, data: KnOverviewData, { hostRef, redraw }: { hostRef: KnowledgeViewProps['hostRef']; redraw: () => void }): Promise<void> {
  data.cyclesLoading = true;
  redraw();
  const r = await knCall('knowledgeQuery', project.id, folder, 'get_architecture', { aspects: ['cycles'] });
  data.cyclesLoading = false;
  const failed = maybe(r)?.error;
  data.cycles = failed ? { cycles: [], cyclesTotal: null } : KnowledgeModel.architectureModel(r);
  if (failed) data.error = failed;
  if (hostRef.current?.isConnected) redraw();
}

/** The architecture's heading: ask an agent about the code, or look for call cycles. */
function ArchitectureTitle({ folder, looking, onAsk, onCycles }: Readonly<{ folder: string; looking: boolean; onAsk: () => void; onCycles: () => void }>) {
  return (
    <div className="kn-section-title">
      <span>{`Architecture of ${pathBasename(folder)}`}</span>
      <span className="kn-title-actions">
        <AskAgentButton kind="explore" onClick={onAsk} />
        <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="cycles" disabled={looking} onClick={onCycles}>
          {looking ? 'Looking…' : 'Find call cycles'}
        </button>
      </span>
    </div>
  );
}

/** The Overview: shown for the 'overview' view (not a registered view; the tab draws it). */
export function KnowledgeOverview({ project, folder, state: s, body, hostRef, redraw }: Readonly<KnowledgeViewProps>) {
  const fstatus = knFolderStatus(s, folder);
  const generation = fstatus?.index?.indexed_at || '';
  const data = knViewData(s, 'overview', folder);
  const folders = knFolders(project);

  // After each draw, as the legacy renderer did: load what is missing or what the graph's new reading made stale.
  useLayoutEffect(() => {
    if ((!data.arch && !data.loading && !data.error) || (data.generation !== generation && !data.loading)) {
      void knLoadOverview(project, folder, data, generation).then(() => {
        if (hostRef.current?.isConnected && knVisible(project, body) && knFolder(project, s) === folder && s.view === 'overview') redraw();
      });
    }
  });

  let archNode: ReactNode;
  if (data.error) archNode = <div className="kn-notice-error">{textOr(data.error)}</div>;
  else if (!data.arch) archNode = <div className="kn-loading">Reading the architecture…</div>;
  else
    archNode = (
      <>
        <KnArchitecture project={project} folder={folder} arch={data.arch} />
        {data.schema ? <KnSchema schema={data.schema} /> : null}
      </>
    );

  return (
    <div className="kn-page">
      <div className="kn-section-title">{folders.length > 1 ? 'Folders' : 'Folder'}</div>
      <div className="kn-folder-grid">
        {folders.map((f) => (
          <KnFolderCard project={project} s={s} f={f} body={body} key={f.path} />
        ))}
      </div>
      <ArchitectureTitle
        folder={folder}
        looking={!!data.cyclesLoading}
        onAsk={() => knAskAgent(project, folder, 'explore', {})}
        onCycles={() => {
          void findCycles(project, folder, data, { hostRef, redraw });
        }}
      />
      {data.cycles ? <KnCycles project={project} folder={folder} cycles={data.cycles} /> : null}
      <div className="kn-arch-grid">{archNode}</div>
    </div>
  );
}
