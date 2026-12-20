// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory tab of a project page: the run bar with its level of autonomy, what needs the user and the board of jobs, with a
// side panel for the job the user opened and the project's settings. Until the user turned the factory on, it says
// what the factory does and asks for the consent.
import { useCallback, useEffect } from 'react';
import type { ReactElement } from 'react';
import type { FactoryState } from '../../../common/factory/types';
import type { PProject } from '../projects/types';
import { AskFactory } from './AskFactory';
import { Board } from './Board';
import { showConsentDialog } from './ConsentDialog';
import { LiveGantt } from './GanttView';
import { useGitFolders } from './git-folders';
import { JobDrawer } from './JobDrawer';
import { queuedNote } from '../../../../shared/src/factory-board-model';
import { NeedsYou } from './NeedsYou';
import { forgetWantedJob, wantedJob } from './pending-job';
import { showQueuePicker } from './QueuePicker';
import { ReportCard } from './ReportCard';
import { useReportSnapshot } from './report-snapshot';
import { RunBar } from './RunBar';
import { SettingsPanel } from './SettingsPanel';
import { useTabState } from './tab-state';
import { useFactoryState } from './use-factory-state';
import { ViewSwitch } from './ViewSwitch';
import type { JobsView } from './ViewSwitch';

type Mode = 'queue' | 'one';

function Intro({ project }: Readonly<{ project: PProject }>): ReactElement {
  return (
    <section className="fx-intro">
      <h3 className="fx-title">Software factory</h3>
      <p className="fx-intro-text">
        The factory takes a piece of work (a plan item, a todo or a GitHub issue) from intake to a pull request, alone: it writes the spec,
        builds the change in a worktree, runs your checks, has it reviewed and goes as far as the level you choose.
      </p>
      <p className="fx-intro-text">Nothing runs until you enable it, and you can pause or stop it at any time.</p>
      <div>
        <button type="button" className="fx-btn fx-btn-primary" onClick={() => showConsentDialog({ projectId: project.id, projectName: project.name, what: 'enable' })}>
          Enable the factory...
        </button>
      </div>
    </section>
  );
}

function Settings({ project, state, folders }: Readonly<{ project: PProject; state: FactoryState; folders: string[] | null }>): ReactElement {
  if (folders === null) return <div className="fx-note">Loading the folders...</div>;
  return <SettingsPanel projectId={project.id} projectName={project.name} settings={state.settings} folders={folders} defaultFolder={state.defaultFolder ?? null} folderViews={state.folders ?? []} providers={state.providers} providerQuota={state.providerQuota} />;
}

function Enabled({ project, state, body }: Readonly<{ project: PProject; state: FactoryState; body: HTMLElement }>): ReactElement {
  // What the user opened stays when the page draws the tab again.
  const [selectedId, setSelectedId] = useTabState<string | null>(project.id, 'drawer', null);
  const [settingsOpen, setSettingsOpen] = useTabState(project.id, 'settings-open', false);
  const [view, setView] = useTabState<JobsView>(project.id, 'view', 'board');
  const folders = useGitFolders(project);
  const snapshot = useReportSnapshot(project.id, state.report, body);
  // A pull request's banner may have asked for a job to be open.
  useEffect(() => {
    const wanted = wantedJob(project.id);
    if (wanted !== null) setSelectedId(wanted);
    forgetWantedJob(project.id);
  }, [project.id, setSelectedId]);
  const onClose = useCallback(() => setSelectedId(null), [setSelectedId]);
  const onOpen = useCallback((job: { id: string }) => setSelectedId(job.id), [setSelectedId]);
  const selected = state.jobs.find(job => job.id === selectedId);
  const { settings } = state;
  const gantt = settings.gantt !== false;
  const pick = (mode: Mode): void => showQueuePicker({ projectId: project.id, mode, marks: state.marks, level: settings.level, folders: folders ?? [], jobs: state.jobs, mergedCount: state.mergedCount ?? 0 });
  return (
    <div className="fx-layout">
      <div className="fx-main">
        <div className="fx-toolbar">
          <h3 className="fx-title">Software factory</h3>
          <button type="button" className="fx-btn" aria-pressed={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>Settings</button>
        </div>
        {snapshot.report ? <ReportCard projectId={project.id} report={snapshot.report} level={settings.level} jobs={state.jobs} onDone={snapshot.hide} /> : null}
        <RunBar projectId={project.id} projectName={project.name} state={state} onPick={pick} />
        <AskFactory projectId={project.id} />
        {settingsOpen ? <Settings project={project} state={state} folders={folders} /> : null}
        <NeedsYou projectId={project.id} jobs={state.jobs} onOpen={onOpen} />
        {gantt ? <ViewSwitch view={view} onChange={setView} /> : null}
        {gantt && view === 'gantt' ? <LiveGantt jobs={state.jobs} onOpen={onOpen} /> : <Board jobs={state.jobs} onOpen={onOpen} waiting={job => queuedNote(job, { startedToday: state.startedToday, running: state.running, paused: state.paused, settings })} />}
      </div>
      {selected ? <JobDrawer key={selected.id} projectId={project.id} job={selected} onClose={onClose} /> : null}
    </div>
  );
}

export function FactoryTab({ project, body }: Readonly<{ project: PProject; body: HTMLElement }>): ReactElement {
  const { state, error, retry } = useFactoryState(project.id);
  // The body is the page's: the sheet styles it (a full-width column) while this tab is in it.
  useEffect(() => {
    body.classList.add('fx-body');
    return () => body.classList.remove('fx-body');
  }, [body]);
  let content: ReactElement;
  if (error !== null) {
    content = (
      <div className="fx-note fx-error" role="alert">
        {error} <button type="button" className="fx-link-btn" onClick={retry}>Try again</button>
      </div>
    );
  } else if (state === null) {
    content = <div className="fx-note">Loading the factory...</div>;
  } else {
    content = state.settings.enabled ? <Enabled project={project} state={state} body={body} /> : <Intro project={project} />;
  }
  return <div className="fx-tab-root">{content}</div>;
}
