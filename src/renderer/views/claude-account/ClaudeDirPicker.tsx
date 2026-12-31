// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Choosing a Claude account, which is a folder (CLAUDE_CONFIG_DIR): the one of
// a project's sessions, or a new one for a session about to start. A new
// folder is written by hand, with ~/ or whole, or picked with Browse.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { loadProjects } from '../../app/shell/projects';
import { claudeAccounts, loadClaudeAccounts } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { FormDialog } from '../../ui/FormDialog';
import { confirmOnTarget } from '../../ui/overlay-target';

/** Add the folder written by the user and give its account; throws what is wrong with it. */
export async function addClaudeFolder(folder: string): Promise<string> {
  let result = await window.api.addClaudeFolder(folder);
  if (result?.confirm) {
    if (!confirmOnTarget(result.confirm)) throw new Error('Choose another folder.');
    result = await window.api.addClaudeFolder(folder, true);
  }
  if (!result?.ok || !result.id) throw new Error(result?.error || 'The folder could not be added.');
  await loadClaudeAccounts();
  return result.id;
}

/** The folder's field, with Browse beside it. */
export function ClaudeFolderField({ value, onChange }: Readonly<{ value: string; onChange: (folder: string) => void }>): ReactElement {
  const browse = async (): Promise<void> => {
    const folder = await window.api.chooseClaudeFolder();
    if (folder) onChange(folder);
  };
  return (
    <div className="folder-input-row claude-folder-row">
      <input type="text" className="claude-folder-input" aria-label="Claude folder" placeholder="~/.claude-work" autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.currentTarget.value)} />
      <button
        type="button"
        className="add-project-browse-btn"
        onClick={() => {
          void browse();
        }}
      >
        Browse…
      </button>
    </div>
  );
}

const NEW = 'new';

interface PickerProps {
  title: string;
  /** The account chosen now: '' for Automatic. */
  current: string;
  /** What Automatic led to the last time (its folder for the screen), when known. */
  automatic: string | null;
  onSave: (id: string | null) => Promise<void>;
  onClose: () => void;
}

/** The accounts to choose from, Automatic first and a new folder last. */
export function ClaudeDirPicker({ title, current, automatic, onSave, onClose }: Readonly<PickerProps>): ReactElement {
  const accounts = useValue(claudeAccounts);
  const [chosen, setChosen] = useState(current);
  const [folder, setFolder] = useState('');
  const option = (id: string, label: string, note?: string | null) => (
    <label key={id} className="claude-account-option">
      <input type="radio" name="claude-account" value={id} checked={chosen === id} onChange={() => setChosen(id)} />
      <span className="claude-account-name">{label}</span>
      {note ? <span className="claude-account-note">{note}</span> : null}
    </label>
  );
  return (
    <FormDialog
      title={title}
      primaryLabel="Save"
      focusSelector="input:checked"
      onCancel={onClose}
      onSubmit={async () => {
        await onSave(chosen === NEW ? await addClaudeFolder(folder) : chosen || null);
        onClose();
      }}
    >
      <div className="claude-account-list" role="radiogroup" aria-label="Claude account">
        {option('', 'Automatic', automatic ? `local.sh or the shell: last time ${automatic}` : 'local.sh or the shell')}
        {accounts.map((account) => option(account.id, account.label, account.signedIn ? null : 'not signed in'))}
        {option(NEW, 'New folder')}
        <ClaudeFolderField
          value={folder}
          onChange={(value) => {
            setFolder(value);
            setChosen(NEW);
          }}
        />
      </div>
      <div className="add-project-hint">Used by the new sessions and terminals of this project. A conversation already there stays in its own account. In a new folder, Claude Code asks you to sign in.</div>
    </FormDialog>
  );
}

/** A new folder for the session about to start. */
function NewAccountDialog({ onStart, onClose }: Readonly<{ onStart: (id: string) => void; onClose: () => void }>): ReactElement {
  const [folder, setFolder] = useState('');
  return (
    <FormDialog
      title="New Claude account"
      primaryLabel="Start session"
      focusSelector=".claude-folder-input"
      onCancel={onClose}
      onSubmit={async () => {
        const id = await addClaudeFolder(folder);
        onClose();
        onStart(id);
      }}
    >
      <ClaudeFolderField value={folder} onChange={setFolder} />
      <div className="add-project-hint">The folder of the account: Claude Code asks you to sign in there. It stays in the list for the next sessions.</div>
    </FormDialog>
  );
}

/** Shows a dialog that is portalled where the user is; `render` gets what closes it. */
function open(render: (close: () => void) => ReactElement): void {
  const root = document.createElement('div');
  mountIsland(
    root,
    render(() => {
      unmountIsland(root, { sync: true });
    }),
    { sync: true },
  );
}

/** "Claude account…" of a project. */
export async function openProjectAccountPicker(project: { id: string; name: string; root: string; claudeConfigDir?: string | null }): Promise<void> {
  const answer = await window.api.getClaudeAccounts(null, project.root).catch(() => null);
  if (answer) claudeAccounts.set(answer.accounts);
  const last = answer?.accounts.find((account) => account.id === answer.lastUsed);
  open((close) => (
    <ClaudeDirPicker
      title={`Claude account — ${project.name}`}
      current={project.claudeConfigDir || ''}
      automatic={last?.label || null}
      onClose={close}
      onSave={async (claudeConfigDir) => {
        const result = await window.api.updateProject(project.id, { claudeConfigDir });
        if (result?.error) throw new Error(result.error);
        project.claudeConfigDir = claudeConfigDir;
        void loadProjects();
      }}
    />
  ));
}

/** "Claude, new account…": adds a folder and starts a session with it. */
export function openNewAccountDialog(onStart: (id: string) => void): void {
  open((close) => <NewAccountDialog onStart={onStart} onClose={close} />);
}
