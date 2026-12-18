// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session dialogs of the former dialogs.js as React: New Session, Resume
// Session and Add Folder. The same overlay and dialog classes, role and aria
// attributes, headings, error line, buttons and keys.
// Dialog rule: a click on the backdrop does nothing. These hold typed work, and
// a stray click used to throw it away. Escape and Cancel are the ways out.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { launchNewSession, launchOf, openSession } from '../../app/shell/open-session';
import { mountIsland, unmountIsland } from '../../app/mount';
import { launchSettingsOf } from '../../app/shell/launch-record';
import { loadProjects } from '../../app/shell/projects';
import { appendToPageBody } from '../../ui/overlay-target';
import { shortProjectPath } from '../../ui/utils';
import { useGlobalEvent } from '../sidebar/owner-document';
import { FormModel } from '../session-config-form/form-model';
import type { Values } from '../session-config-form/form-model';
import { SessionConfigForm, nextFormUid } from '../session-config-form/SessionConfigForm';
import type { LaunchProject, LaunchSession } from './session-launch';
import { runtimeLabel } from './session-launch';

/** Put `element` in a div of the page's body (as the legacy dialogs appended their overlay); the returned function takes it away. */
function openInBody(render: (close: () => void) => ReactElement): () => void {
  const container = document.createElement('div');
  // A container with no class: it stays in this page's body and brings nothing forward.
  appendToPageBody(container);
  const close = (): void => {
    unmountIsland(container, { sync: true });
    container.remove();
  };
  mountIsland(container, render(close), { sync: true });
  return close;
}

/** The error text of a thrown value. */
const messageOf = (error: unknown): string => String((error as { message?: unknown } | null)?.message);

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

function SessionDialog({ heading, action, model, uid, plainEnter, onSubmit, onClose }: SessionDialogProps): ReactElement {
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ onSubmit, onClose });
  latest.current = { onSubmit, onClose };

  const submit = (): void => {
    let options: Values;
    try { options = model.getOptions(); } catch (err) {
      setError(messageOf(err));
      return;
    }
    latest.current.onClose();
    latest.current.onSubmit(options);
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;

  useGlobalEvent('document', 'keydown', (event) => {
    const e = event as KeyboardEvent;
    if (e.key === 'Escape') latest.current.onClose();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (plainEnter && !(e.target as Element).matches('input, textarea, select')))) submitRef.current();
  });

  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog" role="dialog" aria-modal="true">
        <h3>{heading}</h3>
        <div className="session-config-fields"><SessionConfigForm model={model} uid={uid} /></div>
        <div className="session-config-error" role="alert" hidden={error === null}>{error}</div>
        <div className="new-session-actions">
          <button type="button" className="new-session-cancel-btn" onClick={() => latest.current.onClose()}>Cancel</button>
          <button type="button" className="new-session-start-btn" onClick={submit}>{action}</button>
        </div>
      </div>
    </div>
  );
}

export interface NewSessionOptions {
  /** The form opens with these settings changed from the folder's defaults. */
  overrides?: unknown;
  /** Called with the options instead of launching a session. */
  onStart?: (options: Values) => unknown;
}

/** New session in `project` for a CLI, with the form of its settings. */
export async function showNewSessionDialog(project: LaunchProject, runtime = 'claude', { overrides, onStart }: NewSessionOptions = {}): Promise<void> {
  const effective = (await window.api.getEffectiveSettings(project.projectPath)) as Values | null | undefined;
  const uid = nextFormUid();
  const model = new FormModel({ runtime, defaults: effective, overrides });
  openInBody(close => (
    <SessionDialog
      heading={`New ${runtimeLabel(runtime)} Session — ${shortProjectPath(project.projectPath)}`}
      action="Start"
      model={model}
      uid={uid}
      plainEnter={false}
      onClose={close}
      onSubmit={(options) => {
        if (onStart) onStart({ ...options, runtime });
        else void launchNewSession(project as never, { ...options, runtime });
      }}
    />
  ));
}

/** Resume with options: `resumeWith` gets the session and the ones picked. */
export async function showResumeSessionDialog(
  session: LaunchSession & { name?: string | null; aiTitle?: string | null; summary?: string | null },
  resumeWith: ((session: LaunchSession, options: Values) => unknown) | undefined = openSession as unknown as (session: LaunchSession, options: Values) => unknown,
): Promise<void> {
  const effective = (await window.api.getEffectiveSettings(session.projectPath)) as Values | null | undefined;
  // Same form as New Session, for the CLI that wrote this session, so a codex
  // session shows and passes codex settings rather than Claude's.
  const runtime = session.runtime || 'claude';
  const sessionName = session.name || session.aiTitle || session.summary || session.sessionId.slice(0, 8);
  const uid = nextFormUid();
  // A session that has not written a transcript yet opens with what its launch chose, so that what is not changed stays as launched.
  const model = new FormModel({ runtime, defaults: effective, overrides: launchSettingsOf(await launchOf(session), runtime), resume: true });
  openInBody(close => (
    <SessionDialog
      heading={`Resume ${runtimeLabel(runtime)} Session — ${sessionName}`}
      action="Resume"
      model={model}
      uid={uid}
      plainEnter
      onClose={close}
      onSubmit={options => { (resumeWith as (session: LaunchSession, options: Values) => unknown)(session, options); }}
    />
  ));
}

// ---- Add folder ----

interface AddProjectDialogProps {
  onAdded?: unknown;
  onClose: () => void;
}

function AddProjectDialog({ onAdded, onClose }: AddProjectDialogProps): ReactElement {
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
    const projectPath = (pathInput.current as HTMLInputElement).value.trim();
    if (!projectPath) {
      showError('Please enter a folder path.');
      return;
    }
    setDisplay('none');
    const result = (await window.api.addProject(projectPath)) as { error?: string; projectPath?: string };
    if (result.error) {
      showError(result.error);
      return;
    }
    latest.current.onClose();

    await loadProjects();
    const added = latest.current.onAdded;
    if (typeof added === 'function') added(result.projectPath || projectPath);
  }
  const addRef = useRef(addProject);
  addRef.current = addProject;

  useLayoutEffect(() => { pathInput.current?.focus(); }, []);
  useGlobalEvent('document', 'keydown', (event) => {
    const e = event as KeyboardEvent;
    if (e.key === 'Escape') latest.current.onClose();
    if (e.key === 'Enter') void addRef.current();
  });

  return (
    <div className="add-project-overlay">
      <div className="add-project-dialog">
        <h3>Add Folder</h3>
        <div className="add-project-hint">Select a folder. Its sessions appear in the Sessions tab. To start a session in a folder that is already listed, use the + on its header.</div>
        <div className="folder-input-row">
          <input type="text" id="add-project-path" ref={pathInput} placeholder="/path/to/folder" autoComplete="off" spellCheck={false} />
          <button className="add-project-browse-btn" onClick={async () => {
            const folder = await window.api.browseFolder();
            if (folder && pathInput.current) pathInput.current.value = String(folder);
          }}>Browse</button>
        </div>
        <div className="add-project-error" id="add-project-error" style={display ? { display } : undefined}>{error}</div>
        <div className="add-project-actions">
          <button className="add-project-cancel-btn" onClick={() => latest.current.onClose()}>Cancel</button>
          <button className="add-project-add-btn" onClick={() => { void addProject(); }}>Add</button>
        </div>
      </div>
    </div>
  );
}

/** Add Folder: asks for a path (or browses for one) and adds it; `onAdded` gets the path that was added. */
export function showAddProjectDialog({ onAdded }: { onAdded?: unknown } = {}): void {
  openInBody(close => <AddProjectDialog onAdded={onAdded} onClose={close} />);
}
