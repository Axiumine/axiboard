// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Preload tab of a project page (project-env-view.js) in React: the
// local.sh of the project folder and of each attached folder, which a
// session's shell sources before it starts. The sidebar lists them; a folder
// without one has a + that makes it; the rules of what a session loads are at
// the top, in the words the phone shows too (env-files-model.ts). One
// ViewerPanel (viewer-panel.js, the CodeMirror editor) serves the tab: it is
// wrapped, never re-created, and its DOM moves between renders, so an unsaved
// edit survives a re-render. Its goldens (testing/golden/r14/__goldens__/env-*.json) pin it.
import * as React from 'react';
import * as EnvFilesModel from '../../../../shared/src/env-files-model';
import type { EnvFileAnswer } from '../../../common/ipc/p3-answers';
import { messageIn, present } from '../../../common/unknown-values';
import { PICONS } from '../../ui/icons';
import { escapeHtml } from '../../ui/utils';
import { filesRoots } from '../files-common/paths';
import type { FilesProject } from '../files-common/paths';
import { bindFilesDivider } from '../project-files/files-tab';
import { shortPathLabel } from '../project-page/settings';
import { takeWantedEnvFolder } from './wanted-folder';
import { projectHelpers } from '../projects/helpers-island';
import { ViewerPanel as PageViewerPanel } from '../viewer/viewer-panel';
import type { ViewerPanelOptions } from '../viewer/viewer-panel';
import { saveRefused, saveWritten } from '../viewer/save-answer';
import { readSourcesAgain } from '../overview/use-sources';
import { StaleSessions } from './StaleSessions';

export type Project = FilesProject & { name: string };
type Root = { path: string; label: string; kind: string };
type Entry = Root & EnvFileAnswer;
type TabState = { selected: string | null; entries: EnvFileAnswer[] | null; error: string | null };

type Panel = { filePath?: string | null; open(title: string, filePath: string | undefined, content: string, result: object): void; confirmLeave(): Promise<boolean> };
type PanelClass = new (host: HTMLElement, options: ViewerPanelOptions) => Panel;

const api = () => window.api;
type Icons = { dashboard(size: number): string; folder(size: number): string; plus(size: number): string };

/**
 * What the tab reads from the rest of the page, through the modules that define it. A test seam: a
 * test that runs the tab outside a page gives stand-ins (test/project-env-view.test.js).
 */
export const envTabPage = {
  icons: (): Icons => PICONS,
  ViewerPanel: (): PanelClass => PageViewerPanel,
  filesRoots: (project: Project): Root[] => filesRoots(project),
  findTreeProject: (id: string): Project | null => projectHelpers().findTreeProject(id),
  selectedProject: (): { id?: string } | null => projectHelpers().selectedProject() as { id?: string } | null,
  shortPathLabel: (p: string): string => shortPathLabel(p),
  bindFilesDivider: (project: Project, container: HTMLElement): void => bindFilesDivider(project, container),
};
const icons = (): Icons => envTabPage.icons();

let envEditor: { host: HTMLElement; panel: Panel; projectId: string | null; dir: string | null } | null = null;
const envTabs = new Map<string, TabState>();
/** The tab on screen redraws its list when its state changes. */
let repaint: (() => void) | null = null;
/** Bumped where the legacy tab drew its list anew (paintEnvList): its rows are new elements then. */
let listSeq = 0;
const paintList = () => { listSeq++; repaint?.(); };

/** Forgets the tabs' state and the editor (a new page, or a test). */
export function resetEnvTabs(): void {
  envEditor = null;
  envTabs.clear();
  listSeq = 0;
}

function envTabState(project: Project): TabState {
  let state = envTabs.get(project.id);
  if (!state) {
    state = { selected: project.root, entries: null, error: null };
    envTabs.set(project.id, state);
  }
  return state;
}

/** The folder that is picked, which has a file; the first that has one in the place of one without. */
function pickedEntry(state: TabState, entries: readonly Entry[]): Entry | undefined {
  if (!entries.some(entry => entry.path === state.selected && entry.exists)) state.selected = entries.find(entry => entry.exists)?.path || null;
  return entries.find(entry => entry.path === state.selected);
}

/** The folder another part of the page asked for, when it has a file. */
function wantedEntry(project: Project, entries: readonly Entry[]): Entry | undefined {
  const wanted = takeWantedEnvFolder(project.id);
  return entries.find(entry => entry.path === wanted && entry.exists);
}

function ensureEnvEditor() {
  if (envEditor) return envEditor;
  const host = document.createElement('div');
  host.className = 'ws-editor-panel';
  const ViewerPanel = envTabPage.ViewerPanel();
  const panel = new ViewerPanel(host, {
    copyPath: true, copyContent: true, language: 'auto',
    onSave: async (filePath: string, content: string, options: unknown) => {
      const result = await api().saveFileForPanel(filePath, content, options);
      if (!result || result.error || result.ok === false) return saveRefused(result, message => showEnvError(envEditor?.projectId ?? null, message), 'Could not save the file.');
      if (envEditor?.projectId) localShChanged(envEditor.projectId);
      return saveWritten(result);
    },
  });
  envEditor = { host, panel, projectId: null, dir: null };
  return envEditor;
}

/** The sessions to restart are others now, and so are the folders that have a file: here and in the Overview. */
function localShChanged(projectId: string): void {
  void readSourcesAgain(projectId, ['restart', 'env']);
}

/** The answer to a change of a folder's file, which is told to those who show it. */
async function told<Answer>(projectId: string, change: Promise<Answer>): Promise<Answer> {
  const answer = await change;
  localShChanged(projectId);
  return answer;
}

/** The sidebar's rows: the project folder, then each attached folder in the project's order, with what main knows of each file. */
export function envEntries(project: Project, state: Pick<TabState, 'entries'>): Entry[] {
  const known = new Map((state.entries || []).map(entry => [entry.path, entry]));
  const roots = envTabPage.filesRoots(project) || [];
  return roots
    .map(root => ({ ...root, ...(known.get(root.path) || {}), label: root.label }))
    .filter(entry => known.has(entry.path));
}

function showEnvError(projectId: string | null, message: string): void {
  const project = projectId ? envTabPage.findTreeProject(projectId) : null;
  if (!project) return;
  envTabState(project).error = message;
  repaint?.();
}

async function loadEnvFiles(project: Project): Promise<TabState> {
  const state = envTabState(project);
  let result: Awaited<ReturnType<typeof window.api.projectEnvFiles>> | { ok?: false; error: string | undefined };
  try { result = await api().projectEnvFiles(project.id); } catch (err) { result = { error: messageIn(err) }; }
  if (result?.ok) {
    state.entries = result.entries || [];
    state.error = null;
  } else {
    state.error = result?.error || 'Could not read the preload files.';
  }
  return state;
}

export function Row({ entry, selected, project, actions }: { entry: Entry; selected: boolean; project?: Project; actions?: Actions }) {
  const icon = entry.kind === 'project' ? icons().dashboard(14) : icons().folder(14);
  const where = envTabPage.shortPathLabel(entry.path) ?? entry.path;
  const fileName = EnvFilesModel.ENV_FILE_NAME;
  void project;
  return (
    <div className={`ws-env-row${selected ? ' selected' : ''}${entry.exists ? '' : ' missing'}`} role="listitem" data-path={entry.path}>
      <button type="button" className="ws-env-open" data-path={entry.path} disabled={!entry.exists} title={entry.filePath || where} onClick={() => { void actions?.open(entry.path); }}>
        <span className="ws-env-icon" dangerouslySetInnerHTML={{ __html: icon }}></span>
        <span className="ws-env-text">
          <span className="ws-env-label">{entry.label}</span>
          <span className="ws-env-file">{entry.exists ? fileName : `No ${fileName} yet`}</span>
        </span>
      </button>
      {entry.exists ? null : (
        <button type="button" className="ws-env-create" data-path={entry.path} title={`Create ${fileName} in ${where}`} aria-label={`Create ${fileName} in ${entry.label}`} onClick={(e) => { void actions?.create(e.currentTarget, entry.path); }} dangerouslySetInnerHTML={{ __html: icons().plus(14) }}></button>
      )}
      {entry.exists && entry.gitIgnored === false ? (
        <div className="ws-env-warn">Not ignored by Git: it could be committed.
          <button type="button" className="ws-env-exclude" data-path={entry.path} title={`Add /${fileName} to this clone's .git/info/exclude, which is never committed`} onClick={(e) => { void actions?.exclude(e.currentTarget, entry.path); }}>Ignore in this clone</button></div>
      ) : null}
    </div>
  );
}

/** The rules of what a session loads, at the top of the sidebar: the shared words. */
export function Rules(): React.ReactElement {
  return (
    <details className="ws-env-rules" open>
      <summary>How the files load</summary>
      <ul>{EnvFilesModel.ENV_RULES.map((rule, i) => <li key={i}>{rule}</li>)}</ul>
    </details>
  );
}

type Actions = { open(dir: string): Promise<void>; create(button: HTMLButtonElement, dir: string): Promise<void>; exclude(button: HTMLButtonElement, dir: string): Promise<void> };

/** The tab, drawn anew at each renderEnvTab (the legacy innerHTML). */
export function EnvTab({ project, body }: { project: Project; body: HTMLElement }): React.ReactElement {
  const [, setTick] = React.useState(0);
  const editorRef = React.useRef<HTMLDivElement>(null);
  const orderRef = React.useRef<HTMLDivElement>(null);
  const filesRef = React.useRef<HTMLDivElement>(null);
  const state = envTabState(project);

  React.useLayoutEffect(() => {
    const redraw = () => setTick(t => t + 1);
    repaint = redraw;
    return () => { if (repaint === redraw) repaint = null; };
  }, []);

  const paintEnvOrder = (entry: Entry | undefined) => {
    const line = orderRef.current;
    if (!line) return;
    line.textContent = entry ? EnvFilesModel.loadOrderText(entry.kind) : '';
    line.hidden = !entry;
  };

  const actions: Actions = React.useMemo(() => {
    async function open(dirPath: string) {
      const st = envTabState(project);
      const entry = envEntries(project, st).find(item => item.path === dirPath);
      if (!entry?.exists) return;
      const host = editorRef.current;
      if (!host) return;
      const ed = ensureEnvEditor();
      const same = ed.projectId === project.id && ed.dir === dirPath && ed.panel.filePath === entry.filePath;
      if (!same && ed.panel.filePath && !(await ed.panel.confirmLeave())) return;
      st.selected = dirPath;
      repaint?.();
      paintEnvOrder(entry);
      if (same) { host.replaceChildren(ed.host); return; }
      const fileName = EnvFilesModel.ENV_FILE_NAME;
      let result: Awaited<ReturnType<typeof window.api.readProjectFile>> | { ok: false; error: string | undefined };
      try { result = await api().readProjectFile(dirPath, fileName); } catch (err) { result = { ok: false, error: messageIn(err) }; }
      if (!host.isConnected || envTabPage.selectedProject()?.id !== project.id || envTabState(project).selected !== dirPath) return;
      if (!result?.ok) {
        host.innerHTML = `<div class="ws-editor-empty">${escapeHtml(result?.error || 'Could not open the file.')}</div>`;
        return;
      }
      ed.projectId = project.id;
      ed.dir = dirPath;
      host.replaceChildren(ed.host);
      ed.panel.open(`${entry.kind === 'project' ? project.name : `${project.name} · ${entry.label}`} · ${fileName}`, result.filePath || entry.filePath, typeof result.content === 'string' ? result.content : '', result);
    }
    async function create(button: HTMLButtonElement, dir: string) {
      button.disabled = true;
      const result = await told(project.id, api().createProjectEnvFile(project.id, dir));
      if (!result?.ok) showEnvError(project.id, result?.error || 'Could not create the file.');
      await loadEnvFiles(project);
      if (!body.isConnected) return;
      paintList();
      if (result?.ok) await open(dir);
    }
    async function exclude(button: HTMLButtonElement, dir: string) {
      button.disabled = true;
      const result = await told(project.id, api().excludeProjectEnvFile(project.id, dir));
      if (!result?.ok) showEnvError(project.id, result?.error || 'Could not change .git/info/exclude.');
      await loadEnvFiles(project);
      if (body.isConnected) paintList();
    }
    return { open, create, exclude };
  }, [project, body]);

  // What renderEnvTab did after drawing: the divider, the open file put back,
  // then the files read, the list drawn again and the file of the folder picked opened.
  React.useLayoutEffect(() => {
    body.classList.add('ws-body--files');
    const editor = present(editorRef.current, 'editor');
    editor.innerHTML = `<div class="ws-editor-empty">Pick a folder to edit its ${escapeHtml(EnvFilesModel.ENV_FILE_NAME)}.</div>`;
    envTabPage.bindFilesDivider(project, present(filesRef.current, 'files'));
    const ed = envEditor;
    const reopened = ed?.projectId === project.id && ed.panel.filePath;
    if (reopened) editor.replaceChildren(ed.host);
    void (async () => {
      await loadEnvFiles(project);
      if (!body.isConnected) return;
      paintList();
      const st = envTabState(project);
      const entries = envEntries(project, st);
      const current = pickedEntry(st, entries);
      paintEnvOrder(current);
      const to = wantedEntry(project, entries) ?? current;
      if (!to || (reopened && ed.dir === to.path)) return;
      await actions.open(to.path);
    })();
  }, [project, body, actions]);

  const entries = envEntries(project, state);
  return (
    <div className="ws-files ws-env" ref={filesRef}>
      <div className="ws-files-side ws-env-side">
        <Rules /><StaleSessions key={project.id} projectId={project.id} />
        <div className="ws-env-error" id="ws-env-error" role="alert" hidden={!state.error}>{state.error || ''}</div>
        <div className="ws-env-list" id="ws-env-list" role="list" aria-label="Preload files">
          {entries.length
            ? entries.map(entry => <Row key={`${entry.path}#${listSeq}`} entry={entry} selected={entry.path === state.selected} project={project} actions={actions} />)
            : <div className="ws-help ws-env-empty">Loading…</div>}
        </div>
      </div>
      <div className="ws-files-divider" role="separator" aria-label="Resize the list" aria-orientation="vertical" tabIndex={0}></div>
      <div className="ws-editor-area ws-env-area">
        <div className="ws-env-order" id="ws-env-order" hidden ref={orderRef}></div>
        <div className="ws-editor" id="ws-env-editor" ref={editorRef}></div>
      </div>
    </div>
  );
}
