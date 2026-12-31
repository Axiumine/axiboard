// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings tab (legacy renderSettings): the project's name, picture, folder and start folder,
// its attached folders and worktree branch, its tracks, the editor's language servers (a card
// views/project-env fills) and the buttons that finish, wake or remove the project. Everything
// saves as it is changed. A draw redraws the same tree: what a new tree started afresh does so
// at each draw (draw.tsx), the elements stay.
import { useRef } from 'react';
import { useDrawField, useDrawState } from './draw';
import type { ReactElement, Ref, RefObject } from 'react';
import { Icon } from '../../ui/Icon';
import { ICONS, PICONS } from '../../ui/icons';
import { pathBasename } from '../projects/helpers';
import { LandingSettings } from '../agent-profiles/LandingSettings';
import { DefaultAgentSelect, useDefaultAgent } from '../agent-profiles/DefaultAgentSelect';
import { CwdField } from './CwdField';
import { htmlElements } from './html-elements';
import { TrackSettingsRow } from './TrackSettingsRow';
import { call } from './shell-page';
import { own as shell } from './shell-calls';
import type { ShellFolder, ShellProject } from './shell-state';
import { own } from './tabs-calls';
import { more } from './tabs-page';
import { alertOnTarget } from '../../ui/overlay-target';
import { claudeAccounts } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { openProjectAccountPicker } from '../claude-account/ClaudeDirPicker';
import { ActivitySettingsGroup } from '../activity/ActivitySettingsGroup';
import { ProjectDataGroup } from '../project-data/ProjectDataGroup';
import { present } from '../../../common/present';

/** The "Saved" mark that flashes beside a field when a save went through (flashSaved turns it on). */
function SavedMark({ id, ref }: Readonly<{ id: string; ref: Ref<HTMLSpanElement> }>): ReactElement {
  return (
    <span className="ws-saved" id={id} ref={ref}>
      <Icon svg={PICONS.check(11)} />
      <span>Saved</span>
    </span>
  );
}

/** Save the name typed in `field`, with a short "Saved"; an empty one, or one main refuses, gives the name back. */
async function saveName(project: ShellProject, field: HTMLInputElement, saved: RefObject<HTMLSpanElement | null>): Promise<void> {
  const name = field.value.trim();
  if (!name) {
    field.value = project.name;
    return;
  }
  if (name === project.name) return;
  const result = await window.api.updateProject(project.id, { name });
  if (result?.error) {
    alertOnTarget(result.error);
    field.value = project.name;
    return;
  }
  project.name = name;
  own.flashSaved(saved.current);
  more.loadProjects();
}

function NameRow({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  const input = useRef<HTMLInputElement | null>(null);
  const saved = useRef<HTMLSpanElement | null>(null);
  const [nameAtDraw] = useDrawState(project.name);
  useDrawField(input, 'value', nameAtDraw);
  return (
    <div className="ws-row">
      <div className="ws-row-k">
        <b>Name</b>
      </div>
      <div className="ws-row-v">
        <input
          type="text"
          className="ws-input"
          id="ws-set-name"
          defaultValue={nameAtDraw}
          spellCheck={false}
          ref={input}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          // Saved on Enter or when the field loses focus.
          onBlur={(e) => {
            void saveName(project, e.currentTarget, saved);
          }}
        />
        <SavedMark id="ws-set-name-saved" ref={saved} />
      </div>
    </div>
  );
}

function FolderRow({ project, folder }: Readonly<{ project: ShellProject; folder: ShellFolder }>): ReactElement {
  const isWorktree = folder.mode === 'worktree';
  return (
    <div className="ws-item ws-frow" data-path={folder.path} data-detail="settings">
      <span className={`ws-frow-icon ${isWorktree ? 'is-worktree' : ''}`}>
        <Icon svg={isWorktree ? PICONS.branch(13) : PICONS.folder(13)} />
      </span>
      <span className="ws-frow-name">{pathBasename(folder.path)}</span>
      <span className="ws-card-meta mono ws-frow-detail">{shell.folderSettingsText(project, folder)}</span>
      <button
        type="button"
        className="ws-ghost ws-ghost--sm ws-item-open"
        title={`Open in ${more.fileManagerName()}`}
        onClick={() => {
          void window.api.openPath(folder.path);
        }}
      >
        <Icon svg={ICONS.folderOpen(11)} />
        <span>Open</span>
      </button>
      <button
        type="button"
        className="ws-ghost ws-ghost--sm ws-item-x"
        title="Detach"
        onClick={() => {
          void call.detachFolderFlow(project, folder);
        }}
      >
        <Icon svg={PICONS.x(12)} />
      </button>
    </div>
  );
}

/** The worktree branch: the name saves on Enter or blur, the switch saves at once. */
/** The Claude account of the project's sessions: a folder (CLAUDE_CONFIG_DIR), chosen in the picker. */
function ClaudeAccountRow({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  const accounts = useValue(claudeAccounts);
  const chosen = project.claudeConfigDir || null;
  return (
    <div className="ws-row">
      <div className="ws-row-k">
        <b>Claude account</b>
        <span>The folder Claude Code runs with. A session can pick its own.</span>
      </div>
      <div className="ws-row-v" id="ws-set-claude-account">
        <span className={chosen ? 'mono ws-path ws-path--clip' : 'ws-path'} title={chosen || 'local.sh or the shell decide'}>
          {chosen ? accounts.find((account) => account.id === chosen)?.label || chosen : 'Automatic'}
        </span>
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          onClick={() => {
            void openProjectAccountPicker(project);
          }}
        >
          <span>Change…</span>
        </button>
      </div>
    </div>
  );
}

/** The worktree branch's field and switch, and their save. */
function useBranchSettings(project: ShellProject) {
  // What the row was drawn with: the markup's own value and tick, which a later save does not rewrite.
  const [shared] = useDrawState(() => project.sharedBranch !== false);
  const [branchAtDraw] = useDrawState(() => project.branchName || '');
  const input = useRef<HTMLInputElement | null>(null);
  const box = useRef<HTMLInputElement | null>(null);
  const saved = useRef<HTMLSpanElement | null>(null);
  const [sharedNow, setSharedNow] = useDrawState(() => project.sharedBranch !== false);
  useDrawField(input, 'value', branchAtDraw);
  useDrawField(box, 'checked', shared);
  const saveBranch = async (): Promise<void> => {
    const branchName = present(input.current, 'branch field').value.trim();
    const checked = present(box.current, 'shared branch switch').checked;
    if (checked === shared && branchName === (project.branchName || '')) return;
    const result = await window.api.updateProject(project.id, { sharedBranch: checked, branchName });
    if (result?.error) {
      alertOnTarget(result.error);
      return;
    }
    project.sharedBranch = checked;
    project.branchName = branchName;
    own.flashSaved(saved.current);
    more.loadProjects();
  };
  return { shared, branchAtDraw, input, box, saved, sharedNow, setSharedNow, saveBranch };
}

function BranchRow({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  const { shared, branchAtDraw, input, box, saved, sharedNow, setSharedNow, saveBranch } = useBranchSettings(project);
  return (
    <div className="ws-row" id="ws-set-branch-row">
      <div className="ws-row-k">
        <b>Worktree branch</b>
        <span id="ws-set-branch-help">{sharedNow ? 'Every new worktree checks out this branch.' : 'Each worktree names its own branch when you attach it.'}</span>
      </div>
      <div className="ws-row-v">
        <input
          type="text"
          className="ws-input mono"
          id="ws-set-branch"
          defaultValue={branchAtDraw}
          placeholder={project.slug ?? ''}
          spellCheck={false}
          title="Enter or click away to save"
          style={sharedNow ? undefined : { display: 'none' }}
          ref={input}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            void saveBranch();
          }}
        />
        <SavedMark id="ws-set-branch-saved" ref={saved} />
        <label className="ws-check ws-check--switch">
          <input
            type="checkbox"
            className="ws-switch-input"
            id="ws-set-shared"
            defaultChecked={shared}
            ref={box}
            onChange={(e) => {
              setSharedNow(e.currentTarget.checked);
              void saveBranch();
            }}
          />
          <span className="ws-switch"></span>Same in every repo
        </label>
      </div>
    </div>
  );
}

function IconRow({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  return (
    <div className="ws-row">
      <div className="ws-row-k">
        <b>Icon</b>
        <span>A PNG, JPG or SVG in place of the initials, cropped to a square.</span>
      </div>
      <div className="ws-row-v">
        {htmlElements(call.markHtml(project, 38, 'proj-mark--lg'))}
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          id="ws-set-icon"
          onClick={() => {
            void own.chooseProjectIcon(project);
          }}
        >
          <Icon svg={PICONS.plus(11)} />
          <span>{project.iconUrl ? 'Change image…' : 'Choose image…'}</span>
        </button>
        {project.iconUrl ? (
          <button
            type="button"
            className="ws-ghost ws-ghost--sm"
            id="ws-set-icon-remove"
            title="Show the initials again"
            onClick={() => {
              void own.saveProjectIcon(project, null);
            }}
          >
            <Icon svg={PICONS.x(11)} />
            <span>Remove</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Save where the project's sessions start. */
async function saveStartFolder(project: ShellProject, defaultCwd: string | null): Promise<void> {
  const result = await window.api.updateProject(project.id, { defaultCwd });
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  more.loadProjects();
}

function StartFolderRow({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  return (
    <div className="ws-row">
      <div className="ws-row-k">
        <b>Sessions start in</b>
        <span>A track can pick its own.</span>
      </div>
      <div className="ws-row-v" id="ws-set-cwd">
        <CwdField
          project={project}
          current={project.defaultCwd}
          firstOptionLabel={`Project folder (${pathBasename(project.root)})`}
          extraOptions={[]}
          onChange={(defaultCwd) => {
            void saveStartFolder(project, defaultCwd);
          }}
        />
      </div>
    </div>
  );
}

/** The agent New session and the Start menus offer first; no row while no agent can start a session. */
function DefaultAgentRow({ project }: Readonly<{ project: ShellProject }>): ReactElement | null {
  const value = useDefaultAgent({ scope: 'project', projectId: project.id, scopeId: project.id });
  if (!value.agents.length) return null;
  return (
    <div className="ws-row">
      <div className="ws-row-k">
        <b>Default agent</b>
        <span>Offered first by New session and Start. A track can pick its own.</span>
      </div>
      <div className="ws-row-v">
        <DefaultAgentSelect value={value} className="ws-select" none="None" />
      </div>
    </div>
  );
}

/** The project's own card: its name, picture, folder, start folder and account. */
function ProjectCard({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  return (
    <div className="ws-card">
      <NameRow project={project} />
      <IconRow project={project} />
      <div className="ws-row">
        <div className="ws-row-k">
          <b>Project folder</b>
          <span>The brief, plan and todos live here.</span>
        </div>
        <div className="ws-row-v">
          <span className="mono ws-path ws-path--clip" title={project.root}>
            {own.shortPathLabel(project.root)}
          </span>
          <button
            type="button"
            className="ws-ghost ws-ghost--sm"
            id="ws-set-open"
            title={`Open in ${more.fileManagerName()}`}
            onClick={() => {
              void window.api.openPath(project.root);
            }}
          >
            <Icon svg={ICONS.folderOpen(12)} />
            <span>Open</span>
          </button>
        </div>
      </div>
      <StartFolderRow project={project} />
      <ClaudeAccountRow project={project} />
      <DefaultAgentRow project={project} />
      <LandingSettings projectId={project.id} />
    </div>
  );
}

function FoldersSection({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  const folders = project.folders || [];
  return (
    <>
      <div className="ws-sec">
        <span>Folders</span>
        <button
          type="button"
          className="ws-ghost ws-ghost--sm ws-ghost--accent"
          id="ws-set-attach"
          onClick={() => {
            void call.attachFolderAsk(project);
          }}
        >
          <Icon svg={PICONS.plus(11)} />
          <span>Attach folder…</span>
        </button>
      </div>
      <div className="ws-card">
        <div id="ws-set-folders">{folders.length ? folders.map((folder) => <FolderRow key={folder.path} project={project} folder={folder} />) : <div className="ws-item ws-item--empty">None attached. Sessions run in the project folder.</div>}</div>
        <BranchRow project={project} />
      </div>
    </>
  );
}

function TracksSection({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  const tracks = project.tracks || [];
  return (
    <>
      <div className="ws-sec">
        <span>Tracks</span>
        <button
          type="button"
          className="ws-ghost ws-ghost--sm ws-ghost--accent"
          id="ws-set-new-track"
          onClick={() => {
            void call.promptNewTrack(project);
          }}
        >
          <Icon svg={PICONS.plus(11)} />
          <span>New track</span>
        </button>
      </div>
      <div className="ws-card" id="ws-set-tracks">
        {tracks.length ? tracks.map((track) => <TrackSettingsRow key={track.id} project={project} track={track} />) : <div className="ws-item ws-item--empty">No tracks. A track is one line of work with its own sessions, start folder and CLI.</div>}
      </div>
    </>
  );
}

/** What finishes, wakes or removes the project. */
function SettingsFoot({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  const snoozed = more.isProjectSnoozed(project);
  return (
    <div className="ws-foot">
      {snoozed ? (
        <button type="button" className="ws-btn" id="ws-set-wake" title={`Wakes ${more.snoozeWakeDescription(project.snoozedUntil ?? '')}`} onClick={() => more.wakeProject(project)}>
          Wake now
        </button>
      ) : null}
      <button type="button" className="ws-btn" id="ws-set-status" onClick={() => more.toggleProjectDone(project)}>
        {project.status === 'done' ? 'Reopen project' : 'Mark as done'}
      </button>
      <button type="button" className="ws-link-danger" id="ws-set-remove" onClick={() => more.removeProjectFlow(project)}>
        Remove project…
      </button>
      <span className="ws-foot-note">Changes save as you make them.</span>
    </div>
  );
}

export function ProjectSettings({ project }: Readonly<{ project: ShellProject }>): ReactElement {
  return (
    <div className="ws-settings ws-rows ws-project-settings">
      <div className="ws-sec">Project</div>
      <ProjectCard project={project} />

      <FoldersSection project={project} />

      <TracksSection project={project} />
      <ActivitySettingsGroup projectId={project.id} />
      <ProjectDataGroup projectId={project.id} />
      <div className="ws-sec">
        <span>Language servers</span>
        <button type="button" className="ws-ghost ws-ghost--sm" id="ws-set-lsp-detect" title="Look at the project's folders again and turn on the servers of new languages">
          Detect again
        </button>
      </div>
      <div className="ws-card" id="ws-set-lsp"></div>

      <SettingsFoot project={project} />
    </div>
  );
}
