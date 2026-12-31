// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab (legacy project-knowledge-view.js: renderKnowledgeTab, knSubnavHtml,
// knWireSubnav, knRenderView): the project folder and each attached folder of the project as a
// code graph. A React tree mounted on the project page's body, the same DOM the legacy tab
// wrote there: the bar of views with the folder picker, a meta line and Refresh, then
// #kn-view, which holds a gate page (no CBM, no folders, a folder without a graph), the
// Overview, the Settings or the view of the registry (registry.ts).
//
// Two kinds of redraw, as in the legacy tab:
// - the whole tab (renderKnowledgeTab: a view or folder picked, an index done, a gate change):
//   #kn-view is made again, so the views start from their data, as from a new innerHTML;
// - only the bar (knStatusChanged when nothing the views show changed, knTabHooks.refreshBar):
//   the views stay as they are, with what is typed in them and their focus.
import { memo, useCallback, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import { present } from '../../../common/present';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import { ScrollingTabs } from '../../ui/ScrollingTabs';
import { KnBusy, KnIcon, KnOption } from './components';
import { knGate } from './gate';
import { KnowledgeOverview } from './overview';
import { knowledgeViewComponent, knowledgeViewRegistered } from './registry';
import { KnowledgeSettings } from './settings';
import { KN_VIEW_IDS, knFolder, knFolderLabel, knFolders, knFolderStatus, knGateSignature, knIndex, knLoadStatus, knNumber, knState, knStatusChanged, knTabHooks, knVisible, renderKnowledgeTab } from './state';
import type { KnFolderRow, KnFolderStatus, KnProject, KnTabState } from './state';

/** Overview and Settings are drawn by the tab itself; the other views are the registry's. */
const knViewOffered = (id: string): boolean => knowledgeViewRegistered(id) || id === 'overview' || id === 'settings';

// --- The bar ---

/** What the bar says of the folder shown: the index job under way, or the size of its graph. */
function subnavMeta(fstatus: KnFolderStatus | null): ReactNode {
  let meta: ReactNode = null;
  if (fstatus?.job && KnowledgeModel.jobActive(fstatus.job))
    meta = (
      <>
        <KnBusy />
        {KnowledgeModel.jobText(fstatus.job)}
      </>
    );
  else if (fstatus?.indexed && fstatus.index) {
    const sum = KnowledgeModel.indexSummary(fstatus.index);
    const when = sum.indexedAt ? ` · ${KnowledgeModel.ago(sum.indexedAt)}` : '';
    meta = `${knNumber(sum.nodes)} nodes · ${knNumber(sum.edges)} links${when}`;
  }
  return meta;
}

interface FolderChoiceProps {
  s: KnTabState;
  folders: KnFolderRow[];
  folder: string | null;
  onFolder: (e: ChangeEvent<HTMLSelectElement>) => void;
}

/** What the picker says after a folder's name: its graph is being made, or it has none. */
function folderMark(st: KnFolderStatus | null): string {
  if (st?.job && KnowledgeModel.jobActive(st.job)) return ' (indexing)';
  return st?.indexed ? '' : ' (not indexed)';
}

/** The folder picker of the bar: a list when there are several folders, else the name of the only one. */
function FolderChoice({ s, folders, folder, onFolder }: Readonly<FolderChoiceProps>) {
  if (folders.length > 1)
    return (
      <select className="ws-select kn-folder-select" aria-label="Folder" value={present(folder, 'folder shown')} onChange={onFolder}>
        {folders.map((f) => {
          const mark = folderMark(knFolderStatus(s, f.path));
          const kind = f.mode === 'worktree' ? ' · worktree' : '';
          return <KnOption key={f.path} value={f.path} label={`${knFolderLabel(f)}${kind}${mark}`} selected={f.path === folder} />;
        })}
      </select>
    );
  if (!folders.length) return null;
  return (
    <span className="kn-folder-one" title={present(folder, 'folder shown')}>
      <KnIcon name="folder" size={12} />
      {knFolderLabel(folders.find((f) => f.path === folder))}
    </span>
  );
}

/** Read the folder shown again (only what changed). */
function RefreshButton({ project, s, body }: Readonly<{ project: KnProject; s: KnTabState; body: HTMLElement }>) {
  return (
    <button
      type="button"
      className="ws-ghost ws-ghost--sm"
      data-kn-act="reindex"
      title="Read the folder again (only what changed)"
      onClick={() => {
        void knIndex(project, knFolder(project, s), body);
      }}
    >
      <KnIcon name="refresh" size={12} />
      <span>Refresh</span>
    </button>
  );
}

export function KnSubnav({ project, body }: Readonly<{ project: KnProject; body: HTMLElement }>) {
  const s = knState(project);
  const view = s.view;
  const views = KnowledgeModel.VIEWS.filter((v) => knViewOffered(v.id));
  const folders = knFolders(project);
  const folder = knFolder(project, s);
  const fstatus = knFolderStatus(s, folder);
  const meta = subnavMeta(fstatus);
  const pick = (id: string) => () => {
    if (s.view === id) return;
    s.view = id;
    renderKnowledgeTab(project, body);
  };
  const onFolder = (e: ChangeEvent<HTMLSelectElement>) => {
    s.folder = e.target.value;
    renderKnowledgeTab(project, body);
  };
  return (
    <div className="git-workspace-subnav kn-subnav">
      <ScrollingTabs
        className="git-workspace-nav kn-nav"
        role="tablist"
        activeSelector=".git-workspace-nav-btn.active"
        barRef={(el) => {
          el?.setAttribute('aria-label', 'Node Knowledge view');
        }}
      >
        {views.map((v) => (
          <button type="button" className={`git-workspace-nav-btn${view === v.id ? ' active' : ''}`} data-kn-view={v.id} role="tab" aria-selected={view === v.id} key={v.id} onClick={pick(v.id)}>
            {v.label}
          </button>
        ))}
      </ScrollingTabs>
      <div className="kn-subnav-side">
        <FolderChoice s={s} folders={folders} folder={folder} onFolder={onFolder} />
        {meta ? <span className="kn-subnav-meta">{meta}</span> : null}
        {fstatus?.indexed ? <RefreshButton project={project} s={s} body={body} /> : null}
      </div>
    </div>
  );
}

// --- The view ---

/** #kn-view: the gate page, or the Overview, the Settings, or the view of the registry (legacy knRenderView). */
const KnView = memo(function KnView({ project, body }: Readonly<{ project: KnProject; body: HTMLElement }>) {
  const s = knState(project);
  const folder = knFolder(project, s);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [, setTick] = useState(0);
  const redraw = useCallback(() => {
    setTick((t) => t + 1);
  }, []);
  const redrawTab = useCallback(() => {
    renderKnowledgeTab(project, body);
  }, [project, body]);
  const gate = knGate(project, s, folder, body);
  let content: ReactNode;
  if (gate) content = <div className="kn-page">{gate}</div>;
  else {
    const props = { project, folder: present(folder, 'folder shown'), body, state: s, hostRef, redraw, redrawTab };
    const View = s.view !== 'settings' && s.view !== 'overview' ? knowledgeViewComponent(s.view) : undefined;
    if (s.view === 'settings') content = <KnowledgeSettings {...props} />;
    else if (View) content = <View {...props} />;
    else content = <KnowledgeOverview {...props} />;
  }
  return (
    <div className="git-workspace-view kn-view" id="kn-view" role="tabpanel" ref={hostRef}>
      {content}
    </div>
  );
});

// --- The tab ---

interface TabProps {
  project: KnProject;
  body: HTMLElement;
  /** Changes at each whole draw: #kn-view mounts again. */
  gen: number;
  /** Changes at each draw: the bar is read again. */
  bar: number;
}

function KnowledgeTab({ project, body, gen }: Readonly<TabProps>) {
  return (
    <>
      <KnSubnav project={project} body={body} />
      <KnView key={gen} project={project} body={body} />
    </>
  );
}

interface Drawn {
  gen: number;
  bar: number;
  project: KnProject;
}

const drawn = new WeakMap<HTMLElement, Drawn>();
/** The body each project's tab was last drawn in, so the one a page redraw left behind is let go. */
const lastBody = new Map<string, HTMLElement>();

function draw(project: KnProject, body: HTMLElement, wholly: boolean): void {
  const prev = drawn.get(body);
  const next: Drawn = { gen: (prev?.gen ?? 0) + (wholly ? 1 : 0), bar: (prev?.bar ?? 0) + 1, project };
  drawn.set(body, next);
  mountIsland(body, <KnowledgeTab project={project} body={body} gen={next.gen} bar={next.bar} />, { sync: true });
}

/** Draw the tab into the project page's body (legacy renderKnowledgeTab). */
export function drawKnowledgeTab(project: KnProject, body: HTMLElement): void {
  const s = knState(project);
  if (!KN_VIEW_IDS.includes(s.view) || !knViewOffered(s.view)) s.view = 'overview';
  body.className = 'ws-body git-workspace-body kn-body';
  const old = lastBody.get(project.id);
  if (old && old !== body && !old.isConnected && isMounted(old)) unmountIsland(old);
  lastBody.set(project.id, body);
  s.gateSig = knGateSignature(project, s);
  draw(project, body, true);
  if (s.stale || !s.status) {
    knLoadStatus(project)
      .then((changed) => {
        if (changed && knVisible(project, body)) knStatusChanged(project);
      })
      .catch(() => {});
  }
}

/** Only the bar again (the second half of legacy knStatusChanged). */
export function refreshKnowledgeBar(project: KnProject, body: HTMLElement): void {
  draw(project, body, false);
}

knTabHooks.render = drawKnowledgeTab;
knTabHooks.refreshBar = refreshKnowledgeBar;
