// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The header of a project window: the project, the tab it shows and the pin (legacy
// projectWindowHeaderHtml). A tab's window shows the other tabs too, to move to one of them in
// place; a comparison, a file and the note show only what they were opened for.
import type { ReactElement } from 'react';
import { useActivitySettings } from '../activity/use-activity-settings';
import { pathBasename } from '../projects/helpers';
import { HeaderStatusDot } from './HeaderStatusDot';
import { htmlElements } from './html-elements';
import { PROJECT_WINDOW_TAB_LABELS, PROJECT_WINDOW_TAB_ORDER, projectWindow } from './project-window';
import { call } from './shell-page';
import { vcsOf } from './vcs-presence';
import { own } from './shell-calls';
import type { ShellProject } from './shell-state';
import { present } from '../../../common/present';

export interface WindowHeaderModel {
  project: ShellProject;
  tabName: string;
  /** What the window is for: the tab's name, Compare, the file's name or Note. */
  label: string;
  /** The other tabs are shown, to move to one of them. */
  tabs: boolean;
  /** The state of the project's sessions as a dot, or ''. */
  state: string;
}

/** What the window is for, as its header and its title say it. */
function windowLabel(win: NonNullable<ReturnType<typeof projectWindow>>, tabName: string): string {
  if (win.compare) return 'Compare';
  if (win.file) return pathBasename(win.file.path) || win.file.path;
  return win.tab === 'note' ? 'Note' : PROJECT_WINDOW_TAB_LABELS[tabName] || 'Overview';
}

/** What the header shows for this window; the window's title is set to it as the header was always drawn. */
export function windowHeaderModel(project: ShellProject, tabName: string): WindowHeaderModel {
  const win = present(projectWindow(), 'project window');
  const label = windowLabel(win, tabName);
  document.title = `${project.name} · ${label}`;
  const state = call.groupState(call.projectSessionsAll(project));
  const tabs = win.tab !== 'note' && !win.compare && !win.file;
  return { project, tabName, label, tabs, state };
}

/** The other tabs of the project; as on its page, Activity is there unless the project turned it off. */
function WindowTabs({ project, tabName }: Readonly<{ project: ShellProject; tabName: string }>): ReactElement {
  const { settings } = useActivitySettings(project.id);
  const hidden = settings !== null && !(settings.view && settings.index) ? 'activity' : null;
  const vcs = vcsOf(project.id);
  return (
    <nav className="ws-window-tabs" aria-label={`Tabs of ${project.name}`}>
      {PROJECT_WINDOW_TAB_ORDER.filter((tab) => tab !== hidden && (tab !== 'git' || vcs.git) && (tab !== 'hg' || vcs.hg)).map((tab) => (
        <button
          key={tab}
          type="button"
          className={`ws-window-tab-btn${tab === tabName ? ' active' : ''}`}
          data-window-tab={tab}
          aria-current={tab === tabName ? 'page' : undefined}
          onClick={() => {
            void own.switchProjectWindowTab(project, tab);
          }}
        >
          {PROJECT_WINDOW_TAB_LABELS[tab]}
        </button>
      ))}
    </nav>
  );
}

/**
 * `draw`: the page's draw. The pin is a new button at each draw (its key): setupWindowPin, run after
 * every draw, adds its click listener to the button it is given and fills it by hand.
 */
export function ProjectWindowHeader({ model, draw = 0 }: Readonly<{ model: WindowHeaderModel; draw?: number }>): ReactElement {
  const { project, tabName, label, tabs, state } = model;
  return (
    <div className="ws-header ws-header--window">
      <div className="ws-title-row">
        {htmlElements(call.markHtml(project, 26))}
        <div className="ws-title-line">
          <span className="ws-title" title={project.name}>
            {project.name}
          </span>
          {tabs ? null : <span className="ws-window-tab">{label}</span>}
          <span className="ws-title-status">
            <HeaderStatusDot project={project} state={state} />
          </span>
        </div>
        {tabs ? <WindowTabs project={project} tabName={tabName} /> : null}
        <span className="ws-flex"></span>
        <button key={draw} type="button" id="tool-window-pin" className="tool-window-btn" aria-pressed="false"></button>
      </div>
    </div>
  );
}
