// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changed in a project's agent setup since the user last reviewed it,
// opened by the warning's notification. The main process masks every value:
// the file itself is where one is read.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentSetupChanges, AgentSetupFile, AgentSetupLine } from '../../../common/ipc/agent-setup-api';
import { FormDialog } from '../../ui/FormDialog';

const KINDS: Record<AgentSetupLine['sign'], string> = { '+': 'added', '-': 'removed', '~': 'changed' };

/** What stands for something that was left out of a line. */
const LEFT_OUT = /••••|…|\(hidden\)|\(runs a command\)|unfinished statement|too large to compare/;

const leavesOut = (files: readonly AgentSetupFile[]): boolean => files.some(file => file.lines.some(line => LEFT_OUT.test(line.text)));

function Line({ sign, text, line }: Readonly<AgentSetupLine>): ReactElement {
  return (
    <div className={`agent-setup-line agent-setup-line--${KINDS[sign]}`}>
      <span className="agent-setup-sign">{sign}</span>
      <span className="agent-setup-number" title={line ? `Line ${line}` : undefined}>{line ?? ''}</span>
      <span className="agent-setup-text">{sign === '~' ? `${text} (value changed)` : text}</span>
    </div>
  );
}

function File({ file }: Readonly<{ file: AgentSetupFile }>): ReactElement {
  // A removed file is not there to open, and what stands for a folder's further files is no file.
  const openable = file.status !== 'removed' && !file.path.endsWith('/');
  return (
    <section className="agent-setup-file">
      <div className="agent-setup-head">
        <span className="agent-setup-path" title={file.absolute}>{file.path}</span>
        <span className="agent-setup-status">{file.status}</span>
        {openable
          ? <button type="button" className="add-project-cancel-btn agent-setup-open" onClick={() => { void window.api.openFileWindow(file.absolute); }}>Open file</button>
          : null}
      </div>
      {file.reordered ? <div className="agent-setup-note">Lines were reordered</div> : null}
      {file.lines.map((line, i) => <Line key={i} {...line} />)}
    </section>
  );
}

function Body({ answer }: Readonly<{ answer: AgentSetupChanges }>): ReactElement {
  if (!answer.ok) return <div className="agent-setup-note">{answer.error}</div>;
  return (
    <>
      {answer.project ? <div className="agent-setup-project">{answer.project}</div> : null}
      <div className="gg-dialog-hint">Secret values are hidden. Open the file to read it.</div>
      {leavesOut(answer.files)
        ? <div className="agent-setup-note agent-setup-partial">Some of this is hidden or left out, and it can hold code. Read the files before you mark them as reviewed.</div>
        : null}
      {answer.files.length
        ? <div className="agent-setup-list">{answer.files.map(file => <File key={file.absolute} file={file} />)}</div>
        : <div className="agent-setup-note">Nothing has changed since you last reviewed it.</div>}
    </>
  );
}

export function ChangesDialog({ projectId, onClose }: Readonly<{ projectId: string; onClose: () => void }>): ReactElement | null {
  const [answer, setAnswer] = useState<AgentSetupChanges | null>(null);
  const load = async (): Promise<void> => { setAnswer(await window.api.getAgentSetupChanges(projectId)); };
  // Once: another project, or the same one asked again, is another dialog (install.tsx).
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- read once, when the dialog opens

  if (!answer) return null;
  const review = answer.ok && answer.files.length ? answer : null;
  const submit = async (): Promise<void> => {
    if (!review) {
      onClose();
      return;
    }
    const done = await window.api.acceptAgentSetup(projectId, review.hash);
    if (done.ok) {
      onClose();
      return;
    }
    if (done.error !== 'CHANGED') throw new Error(done.error);
    await load();
    throw new Error('It changed again. Check the new list.');
  };

  // Cmd/Ctrl+Enter alone: an Enter typed as the dialog opens must not review anything.
  return (
    <FormDialog
      title="Agent setup changes"
      className="agent-setup-dialog"
      primaryLabel={review ? 'Mark as reviewed' : 'Close'}
      cancelLabel="Close"
      singleButton={!review}
      modifierEnterOnly
      focusSelector=".gg-dialog-cancel, .gg-dialog-primary"
      onSubmit={submit}
      onCancel={onClose}
    >
      <Body answer={answer} />
    </FormDialog>
  );
}
