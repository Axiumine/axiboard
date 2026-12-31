// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the Node Knowledge tab is not usable yet (legacy knGateHtml, knSetupHtml and
// knWireGate): no CBM, an old one, no folders, a folder without a graph. knGate returns
// the page for the situation, or null when the view itself can be drawn.
import { useRef } from 'react';
import type { ReactElement } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import { programTrouble } from '../../../../shared/src/knowledge-program';
import { present } from '../../../common/present';
import { pageDeps } from './page-deps';
import { pathBasename } from '../worktrees/worktrees-list';
import { KnBusy, KnIcon, KnNotice, KnOption } from './components';
import { knCall, knDownload, knFolderStatus, knFolders, knIndex, knIndexAll, knPickBinary, knRedraw, knState } from './state';
import type { KnBinary, KnProject, KnStatus, KnTabState } from './state';

const RELEASES = 'https://github.com/DeusData/codebase-memory-mcp/releases';

const restart = (project: KnProject) => async () => {
  await knCall('knowledgeRestart');
  knState(project).stale = true;
  knRedraw(project);
};

const openReleases = (project: KnProject) => () => {
  void window.api.openExternal(knState(project).status?.binary?.releasePage || RELEASES);
};

/** The setup notice's buttons: install or update, pick another program, the releases. While it installs, the step instead. */
function KnSetupActions({ project, bin, step }: Readonly<{ project: KnProject; bin: KnBinary; step: string | null }>) {
  const found = bin.found;
  return (
    <div className="kn-notice-actions">
      {step ? (
        <>
          <KnBusy />
          <span className="kn-notice-step">{step}</span>
        </>
      ) : (
        <>
          {bin.canDownload ? (
            <button
              type="button"
              className="ws-btn ws-btn--primary"
              data-kn-act="download"
              onClick={() => {
                void knDownload(project);
              }}
            >
              <KnIcon name="play" size={12} />
              <span>{`${found ? 'Update' : 'Download and install'} ${bin.pinned}`}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="ws-btn"
            data-kn-act="pick-binary"
            onClick={() => {
              void knPickBinary(project);
            }}
          >
            Choose the program…
          </button>
          <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="releases" onClick={openReleases(project)}>
            <KnIcon name="globe" size={12} />
            <span>Releases</span>
          </button>
        </>
      )}
    </div>
  );
}

function KnSetup({ project, bin, trouble }: Readonly<{ project: KnProject; bin: KnBinary; trouble: { title: string; text: string } }>) {
  const found = bin.found;
  const dl = bin.download;
  const step = dl && !dl.error ? ({ download: 'Downloading…', verify: 'Checking the download…', install: 'Installing…' } as Record<string, string>)[String(dl.step)] || 'Working…' : null;
  return (
    <div className="kn-notice">
      <div className="kn-notice-title">{trouble.title}</div>
      <div className="kn-notice-text">{trouble.text}</div>
      {bin.canDownload && !found ? (
        <div className="kn-notice-text muted">
          {"The download is checked against the release's checksums and installed into "}
          <span className="mono">{bin.installDir}</span>
          {", where CBM's own installer puts it, without changing any agent's configuration."}
        </div>
      ) : null}
      {dl?.error ? <div className="kn-notice-error">{dl.error}</div> : null}
      <KnSetupActions project={project} bin={bin} step={step} />
    </div>
  );
}

/** The folder has no graph: the mode to read it in, and the button that indexes it. */
function KnIndexNotice({ project, s, folder, body }: Readonly<{ project: KnProject; s: KnTabState; folder: string; body: HTMLElement }>) {
  const mode = useRef<HTMLSelectElement | null>(null);
  const status = s.status;
  const fstatus = knFolderStatus(s, folder);
  const failed = fstatus?.job?.state === 'failed' ? <div className="kn-notice-error">{KnowledgeModel.jobText(fstatus.job)}</div> : null;
  const current = status?.settings?.mode || 'full';
  const name = pathBasename(folder);
  return (
    <div className="kn-notice">
      <div className="kn-notice-title">{`${name} has no code graph yet`}</div>
      <div className="kn-notice-text">
        Indexing reads the source of <span className="mono">{folder}</span> into a graph of its functions, classes, routes and the calls between them, kept by codebase-memory-mcp on this computer. The graph stays there.
      </div>
      {failed}
      <div className="kn-notice-actions">
        <select className="ws-select" data-kn-field="mode" aria-label="Index mode" defaultValue={current} ref={mode}>
          {KnowledgeModel.INDEX_MODES.map((m) => (
            <KnOption key={m.id} value={m.id} label={`${m.label} · ${m.hint}`} selected={m.id === current} />
          ))}
        </select>
        <button
          type="button"
          className="ws-btn ws-btn--primary"
          data-kn-act="index"
          onClick={() => {
            void knIndex(project, folder, body, mode.current?.value);
          }}
        >
          <KnIcon name="play" size={12} />
          <span>{`Index ${name}`}</span>
        </button>
        {knFolders(project).length > 1 ? (
          <button
            type="button"
            className="ws-btn"
            data-kn-act="index-all"
            onClick={() => {
              void knIndexAll(project, body, mode.current?.value);
            }}
          >
            Index every folder
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The button that starts codebase-memory-mcp again. */
function restartButton(project: KnProject, label: string): ReactElement {
  return (
    <button
      type="button"
      className="ws-btn"
      data-kn-act="restart"
      onClick={() => {
        void restart(project)();
      }}
    >
      <KnIcon name="refresh" size={12} />
      <span>{label}</span>
    </button>
  );
}

/** The project has nothing to index: attach a folder. */
function noFoldersNotice(project: KnProject): ReactElement {
  return (
    <KnNotice
      title="No folders to index"
      text="Node Knowledge turns the project folder and each folder attached to the project into a code graph. Attach the repositories this project works in."
      actions={
        <button
          type="button"
          className="ws-btn ws-btn--primary"
          data-kn-act="attach"
          onClick={() => {
            pageDeps.attachFolderAsk(project);
          }}
        >
          <KnIcon name="plus" size={12} />
          <span>Attach folder…</span>
        </button>
      }
    />
  );
}

/** The first index of a folder is running. */
function readingNotice(job: Parameters<typeof KnowledgeModel.jobText>[0], folder: string | null): ReactElement {
  return (
    <div className="kn-notice kn-notice--busy">
      <div className="kn-notice-title">
        <KnBusy />
        {KnowledgeModel.jobText(job)}
      </div>
      <div className="kn-notice-text">
        codebase-memory-mcp is reading <span className="mono">{pathBasename(folder)}</span>. A large repository takes a minute or two the first time; afterwards only what changed is read again.
      </div>
    </div>
  );
}

/** The page for what is in the way, or null (legacy knGateHtml; its click handlers are knWireGate's). */
export function knGate(project: KnProject, s: KnTabState, folder: string | null, body: HTMLElement): ReactElement | null {
  if (s.error) return <KnNotice title="Node Knowledge could not start" text={s.error} actions={restartButton(project, 'Try again')} />;
  if (!s.status) return <div className="kn-loading">Looking for codebase-memory-mcp…</div>;
  const blocked = programPage(project, s.status);
  if (blocked) return blocked;
  if (!knFolders(project).length) return noFoldersNotice(project);
  return s.view === 'settings' || s.view === 'lens' ? null : folderPage(project, s, folder, body);
}

/** The page for a program that cannot be used: not found or too old, or one that keeps stopping. */
function programPage(project: KnProject, status: KnStatus): ReactElement | null {
  const bin = status.binary || {};
  const trouble = programTrouble(bin);
  if (trouble) return <KnSetup project={project} bin={bin} trouble={trouble} />;
  if (status.client?.halted) return <KnNotice title="codebase-memory-mcp keeps stopping" text={status.client.error || ''} actions={restartButton(project, 'Start it again')} />;
  return null;
}

/** The page for a folder whose graph is not there yet: being read for the first time, or not made. */
function folderPage(project: KnProject, s: KnTabState, folder: string | null, body: HTMLElement): ReactElement | null {
  const fstatus = knFolderStatus(s, folder);
  // Only a first index hides the view; a refresh of a graph there is shown in the bar.
  if (fstatus?.job && KnowledgeModel.jobActive(fstatus.job) && !fstatus.indexed) return readingNotice(fstatus.job, folder);
  if (!fstatus?.indexed) return <KnIndexNotice project={project} s={s} folder={present(folder, 'folder shown')} body={body} />;
  return null;
}
