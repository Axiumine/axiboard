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
import { PICONS } from '../../ui/icons';
import { filesRoots } from '../files-common/paths';
import { bindFilesDivider } from '../project-files/files-tab';
import { shortPathLabel } from '../project-page/settings';
import { projectHelpers } from '../projects/helpers-island';
import { ViewerPanel as PageViewerPanel } from '../viewer/viewer-panel';
import { StaleSessions } from './StaleSessions';
import { afterEnvDraw, envActions } from './env-actions';
import type { Actions } from './env-actions';
import { envMemory, envTabState, knownEntries } from './env-store';
import type { Entry, PanelClass, Project, Root, TabState } from './env-store';
import { CreateFile, NotIgnored, OpenFolder } from './EnvRowParts';

export { resetEnvTabs } from './env-store';
export type { Project };

type Icons = { dashboard(size: number): string; folder(size: number): string; plus(size: number): string };

/**
 * What the tab reads from the rest of the page, through the modules that define it. A test seam: a
 * test that runs the tab outside a page gives stand-ins (test/project-env-view.test.js).
 */
export const envTabPage = {
  icons: (): Icons => PICONS,
  ViewerPanel: (): PanelClass => PageViewerPanel,
  filesRoots: (project: Project): Root[] | undefined => filesRoots(project),
  findTreeProject: (id: string): Project | null => projectHelpers().findTreeProject(id),
  selectedProject: (): { id?: string } | null => projectHelpers().selectedProject(),
  shortPathLabel: (p: string): string | undefined => shortPathLabel(p),
  bindFilesDivider: (project: Project, container: HTMLElement): void => bindFilesDivider(project, container),
};
const icons = (): Icons => envTabPage.icons();

/** The sidebar's rows: the project folder, then each attached folder in the project's order, with what main knows of each file. */
export function envEntries(project: Project, state: Pick<TabState, 'entries'>): Entry[] {
  return knownEntries(envTabPage.filesRoots(project), state);
}

export function Row({ entry, selected, actions }: Readonly<{ entry: Entry; selected: boolean; project?: Project; actions?: Actions }>) {
  const icon = entry.kind === 'project' ? icons().dashboard(14) : icons().folder(14);
  const where = envTabPage.shortPathLabel(entry.path) ?? entry.path;
  return (
    <div className={`ws-env-row${selected ? ' selected' : ''}${entry.exists ? '' : ' missing'}`} role="listitem" data-path={entry.path}>
      <OpenFolder entry={entry} icon={icon} where={where} actions={actions} />
      {entry.exists ? null : <CreateFile entry={entry} icon={icons().plus(14)} where={where} actions={actions} />}
      {entry.exists && entry.gitIgnored === false ? <NotIgnored path={entry.path} actions={actions} /> : null}
    </div>
  );
}

/** The rules of what a session loads, at the top of the sidebar: the shared words. */
export function Rules(): React.ReactElement {
  return (
    <details className="ws-env-rules" open>
      <summary>How the files load</summary>
      <ul>
        {EnvFilesModel.ENV_RULES.map((rule, i) => (
          <li key={i}>{rule}</li>
        ))}
      </ul>
    </details>
  );
}

/** Draws the tab again when its state changes, while it is on screen. */
function useRepaint(): void {
  const [, setTick] = React.useState(0);
  React.useLayoutEffect(() => {
    const redraw = () => setTick((t) => t + 1);
    envMemory.repaint = redraw;
    return () => {
      if (envMemory.repaint === redraw) envMemory.repaint = null;
    };
  }, []);
}

/** The sidebar: the rules, the sessions to restart, what failed and the folders. */
function Side({ project, actions }: Readonly<{ project: Project; actions: Actions }>) {
  const state = envTabState(project);
  const entries = envEntries(project, state);
  return (
    <div className="ws-files-side ws-env-side">
      <Rules />
      <StaleSessions key={project.id} projectId={project.id} />
      <div className="ws-env-error" id="ws-env-error" role="alert" hidden={!state.error}>
        {state.error || ''}
      </div>
      <div className="ws-env-list" id="ws-env-list" role="list" aria-label="Preload files">
        {entries.length ? entries.map((entry) => <Row key={`${entry.path}#${envMemory.listSeq}`} entry={entry} selected={entry.path === state.selected} project={project} actions={actions} />) : <div className="ws-help ws-env-empty">Loading…</div>}
      </div>
    </div>
  );
}

/** The tab, drawn anew at each renderEnvTab (the legacy innerHTML). */
export function EnvTab({ project, body }: Readonly<{ project: Project; body: HTMLElement }>): React.ReactElement {
  const editorRef = React.useRef<HTMLDivElement>(null);
  const orderRef = React.useRef<HTMLDivElement>(null);
  const filesRef = React.useRef<HTMLDivElement>(null);
  useRepaint();
  const context = React.useMemo(() => ({ project, body, page: envTabPage, entries: (state: TabState) => envEntries(project, state), editorRef, orderRef }), [project, body]);
  const actions = React.useMemo(() => envActions(context), [context]);
  React.useLayoutEffect(() => afterEnvDraw(context, filesRef.current, actions), [context, actions]);

  return (
    <div className="ws-files ws-env" ref={filesRef}>
      <Side project={project} actions={actions} />
      <div className="ws-files-divider" role="separator" aria-label="Resize the list" aria-orientation="vertical" tabIndex={0}></div>
      <div className="ws-editor-area ws-env-area">
        <div className="ws-env-order" id="ws-env-order" hidden ref={orderRef}></div>
        <div className="ws-editor" id="ws-env-editor" ref={editorRef}></div>
      </div>
    </div>
  );
}
