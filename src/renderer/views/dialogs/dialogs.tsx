// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session dialogs of the former dialogs.js as React: New Session, Resume
// Session and Add Folder. The same overlay and dialog classes, role and aria
// attributes, headings, error line, buttons and keys.
// Dialog rule: a click on the backdrop does nothing. These hold typed work, and
// a stray click used to throw it away. Escape and Cancel are the ways out.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import { launchNewSession, launchOf, openSession } from '../../app/shell/open-session';
import { launchSettingsOf } from '../../app/shell/launch-record';
import { loadProjects } from '../../app/shell/projects';
import { openContinueDialog, type LaunchContinuation } from './continue-dialog';
import { startChecked } from './agent-launch-checks';
import { switchedOnClis } from './agent-fields';
import { readFolderSettings, saveLastPermissions } from './last-permissions';
import { formOf, NewSessionDialog } from './new-session-dialog';
import { readStartableAgents } from '../agent-profiles/agent-start';
import { openInBody } from './open-in-body';
import { useGlobalEvent } from '../sidebar/owner-document';
import { FormModel } from '../session-config-form/form-model';
import type { Values } from '../session-config-form/form-model';
import { SessionConfigForm, nextFormUid } from '../session-config-form/SessionConfigForm';
import type { LaunchProject, LaunchSession } from './session-launch';
import { runtimeLabel } from './session-launch';
import { present } from '../../../common/present';
import { fieldsIn } from '../../../common/unknown-values';
import { elementOf } from '../../ui/event-target';

/** The error text of a thrown value. */
const messageOf = (error: unknown): string => String(fieldsIn(error).message);

// ---- New session and Resume session ----

interface SessionDialogProps {
  heading: string;
  action: string;
  model: FormModel;
  uid: number;
  /** Enter resumes unless it was typed in a control (the resume dialog); New Session needs Cmd/Ctrl too. */
  plainEnter: boolean;
  /** Called with the chosen options once the dialog has closed. */
  onSubmit: (options: Values) => void;
  onClose: () => void;
}

function SessionDialog({ heading, action, model, uid, plainEnter, onSubmit, onClose }: Readonly<SessionDialogProps>): ReactElement {
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ onSubmit, onClose });
  latest.current = { onSubmit, onClose };

  const submit = (): void => {
    let options: Values;
    try {
      options = model.getOptions();
    } catch (err) {
      setError(messageOf(err));
      return;
    }
    latest.current.onClose();
    latest.current.onSubmit(options);
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;

  useGlobalEvent('document', 'keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') latest.current.onClose();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (plainEnter && !elementOf(e.target)?.matches('input, textarea, select')))) submitRef.current();
  });

  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog" role="dialog" aria-modal="true">
        <h3>{heading}</h3>
        <div className="session-config-fields">
          <SessionConfigForm model={model} uid={uid} />
        </div>
        <div className="session-config-error" role="alert" hidden={error === null}>
          {error}
        </div>
        <div className="new-session-actions">
          <button type="button" className="new-session-cancel-btn" onClick={() => latest.current.onClose()}>
            Cancel
          </button>
          <button type="button" className="new-session-start-btn" onClick={submit}>
            {action}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface NewSessionOptions {
  /** The form opens with these settings changed from the folder's defaults. */
  overrides?: unknown;
  /** Called with the options instead of launching a session. */
  onStart?: ((options: Values) => unknown) | undefined;
  /** The agent picked when the dialog opens. */
  agentId?: string | undefined;
}

/** New session in `project`: with the settings of a CLI, or with an agent. The permissions chosen in it are the next sessions' too. */
export async function showNewSessionDialog(project: LaunchProject, runtime = 'claude', { overrides, onStart, agentId = '' }: NewSessionOptions = {}): Promise<void> {
  const [{ effective: folder, own }, agents, clis] = await Promise.all([readFolderSettings(project.projectPath), readStartableAgents(), switchedOnClis({ id: runtime, label: runtimeLabel(runtime) })]);
  const start = (options: Values, permissions: Values | null): void => {
    void saveLastPermissions(permissions);
    startChecked(project, options, () => (onStart ? onStart(options) : launchNewSession(project, options)));
  };
  const shown = { project, runtime, folder, own, overrides, agents };
  const first = formOf(shown, agentId);
  openInBody((close) => <NewSessionDialog {...shown} first={first} clis={clis} onClose={close} onSubmit={start} />);
}

/** Resume with options: `resumeWith` gets the session and the ones picked. */
export async function showResumeSessionDialog(session: LaunchSession & { name?: string | null; aiTitle?: string | null; summary?: string | null }, resumeWith: ((session: LaunchSession, options: Values) => unknown) | undefined = openSession): Promise<void> {
  const effective = await window.api.getEffectiveSettings(session.projectPath);
  // Same form as New Session, for the CLI that wrote this session, so a codex
  // session shows and passes codex settings rather than Claude's.
  const runtime = session.runtime || 'claude';
  const sessionName = session.name || session.aiTitle || session.summary || session.sessionId.slice(0, 8);
  const uid = nextFormUid();
  // A session that has not written a transcript yet opens with what its launch chose, so that what is not changed stays as launched.
  const model = new FormModel({ runtime, defaults: effective, overrides: launchSettingsOf(await launchOf(session), runtime), resume: true });
  openInBody((close) => (
    <SessionDialog
      heading={`Resume ${runtimeLabel(runtime)} Session — ${sessionName}`}
      action="Resume"
      model={model}
      uid={uid}
      plainEnter
      onClose={close}
      onSubmit={(options) => {
        resumeWith(session, options);
      }}
    />
  ));
}

// ---- Continue in another session ----

/** "Continue in…" (continue-dialog.tsx), which starts the session as this window starts one. */
export const showContinueDialog = (sessionId: string, cli?: string, agentId?: string): Promise<void> => {
  const launch: LaunchContinuation = (place, options) => startChecked(place, options, () => launchNewSession(place, options));
  return openContinueDialog(sessionId, launch, { cli, agentId });
};

// ---- Add folder ----

interface AddProjectDialogProps {
  onAdded?: unknown;
  onClose: () => void;
}

/** What onAdded is when the caller gave something to call with the folder. */
const isAddedCallback = (value: unknown): value is (projectPath: unknown) => unknown => typeof value === 'function';

/** Browse: the folder picked goes into the path field. */
async function browseInto(field: RefObject<HTMLInputElement | null>): Promise<void> {
  const folder = await window.api.browseFolder();
  if (folder && field.current) field.current.value = folder;
}

/** The dialog's path field, its error line, what Add does and its keys. */
function useAddProject({ onAdded, onClose }: AddProjectDialogProps) {
  const pathInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [display, setDisplay] = useState<'block' | 'none' | undefined>(undefined);
  const latest = useRef({ onAdded, onClose });
  latest.current = { onAdded, onClose };

  const showError = (text: string): void => {
    setError(text);
    setDisplay('block');
  };

  async function addProject(): Promise<void> {
    const projectPath = present(pathInput.current, 'path field').value.trim();
    if (!projectPath) {
      showError('Please enter a folder path.');
      return;
    }
    setDisplay('none');
    const result = await window.api.addProject(projectPath);
    if (result.error) {
      showError(result.error);
      return;
    }
    latest.current.onClose();

    await loadProjects();
    const added = latest.current.onAdded;
    if (isAddedCallback(added)) added(result.projectPath || projectPath);
  }
  const addRef = useRef(addProject);
  addRef.current = addProject;

  useLayoutEffect(() => {
    pathInput.current?.focus();
  }, []);
  useGlobalEvent('document', 'keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') latest.current.onClose();
    if (e.key === 'Enter') void addRef.current();
  });

  return { pathInput, error, display, latest, addProject };
}

function AddProjectDialog(props: Readonly<AddProjectDialogProps>): ReactElement {
  const { pathInput, error, display, latest, addProject } = useAddProject(props);

  return (
    <div className="add-project-overlay">
      <div className="add-project-dialog">
        <h3>Add Folder</h3>
        <div className="add-project-hint">Select a folder. Its sessions appear in the Sessions tab. To start a session in a folder that is already listed, use the + on its header.</div>
        <div className="folder-input-row">
          <input type="text" id="add-project-path" ref={pathInput} placeholder="/path/to/folder" autoComplete="off" spellCheck={false} />
          <button
            className="add-project-browse-btn"
            onClick={() => {
              void browseInto(pathInput);
            }}
          >
            Browse
          </button>
        </div>
        <div className="add-project-error" id="add-project-error" style={display ? { display } : undefined}>
          {error}
        </div>
        <div className="add-project-actions">
          <button className="add-project-cancel-btn" onClick={() => latest.current.onClose()}>
            Cancel
          </button>
          <button
            className="add-project-add-btn"
            onClick={() => {
              void addProject();
            }}
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}

/** Add Folder: asks for a path (or browses for one) and adds it; `onAdded` gets the path that was added. */
export function showAddProjectDialog({ onAdded }: { onAdded?: unknown } = {}): void {
  openInBody((close) => <AddProjectDialog onAdded={onAdded} onClose={close} />);
}
