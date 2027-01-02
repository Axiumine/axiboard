// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The New Session dialog: the agent, when one can start, the CLI it runs with, the settings of the session and its
// first message. The same overlay, classes and keys as the other session dialogs (dialogs.tsx).
import { useRef, useState, type ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { messageOf } from '../../../common/unknown-values';
import { app } from '../../app/shell/state';
import { shortProjectPath } from '../../ui/utils';
import { FormModel, type Values } from '../session-config-form/form-model';
import { nextFormUid, SessionConfigForm } from '../session-config-form/SessionConfigForm';
import { actionBranch } from '../agent-profiles/action-branch';
import { ActionChips, actionPrompt, useFormActions } from '../agent-profiles/ActionChips';
import { useGlobalEvent } from '../sidebar/owner-document';
import { AgentSelect, CliSelect, FieldRow, formDefaultsOf, sessionOptionsOf, type CliChoice } from './agent-fields';
import { chosenPermissions, permissionsLine } from './last-permissions';
import { runtimeLabel, type LaunchProject } from './session-launch';

export interface NewSessionDialogProps {
  project: LaunchProject;
  /** The CLI asked for, which a session without an agent runs with. */
  runtime: string;
  /** The folder's effective settings. */
  folder: Values;
  /** The settings the folder has of its own. */
  own: Values;
  /** The settings the form opens with, changed from the folder's. */
  overrides: unknown;
  agents: readonly AgentProfileRow[];
  clis: readonly CliChoice[];
  /** The form the dialog opens with, made by the caller: settings a CLI does not take stop it before anything shows. */
  first: Form;
  /** Called once the dialog has closed, with the chosen options and the permissions the user changed, if any: an agent has its own. */
  onSubmit: (options: Values, permissions: Values | null) => void;
  onClose: () => void;
}

export interface Form {
  agentId: string;
  uid: number;
  model: FormModel;
}

export function formOf({ agents, folder, project, runtime, overrides }: Pick<NewSessionDialogProps, 'agents' | 'folder' | 'project' | 'runtime' | 'overrides'>, agentId: string, cli?: string): Form {
  const agent = agents.find((one) => one.id === agentId);
  const chosen = cli ?? agent?.cli ?? runtime;
  const defaults = formDefaultsOf(agent, chosen, folder, project.projectId);
  // What the form opens changed with is of the CLI that was asked for.
  const model = new FormModel({ runtime: chosen, defaults, overrides: chosen === runtime ? overrides : undefined });
  return { agentId: agent?.id ?? '', uid: nextFormUid(), model };
}

/** The choices and what Start does with them. */
function useNewSession(props: NewSessionDialogProps) {
  const [form, setForm] = useState(props.first);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (): void => {
    let options: Values;
    try {
      options = sessionOptionsOf(
        form.model,
        props.agents.find((agent) => agent.id === form.agentId),
        props.folder,
      );
    } catch (err) {
      setError(messageOf(err));
      return;
    }
    const prompt = message.trim();
    props.onClose();
    props.onSubmit(prompt ? { ...options, initialPrompt: prompt } : options, form.agentId ? null : chosenPermissions(form.model, props.own));
  };

  const pickAgent = (id: string): void => setForm(formOf(props, id));
  const pickCli = (cli: string): void => setForm(formOf(props, form.agentId, cli));
  return { form, message, setMessage, error, submit, pickAgent, pickCli };
}

/** The picked agent's actions: one writes the first message, with the folder's branch. */
function ActionsRow({ agentId, project, onPrompt }: Readonly<{ agentId: string; project: LaunchProject; onPrompt: (prompt: string) => void }>): ReactElement | null {
  const actions = useFormActions(agentId);
  if (!actions.length) return null;
  const pick = async (action: (typeof actions)[number]): Promise<void> => {
    const branch = action.prompt.includes('{{branch}}') ? await actionBranch(project.projectPath, project.projectId) : '';
    const name = app.cachedProjectTree.projects.find((one) => one.id === project.projectId)?.name ?? shortProjectPath(project.projectPath);
    onPrompt(actionPrompt(action, { project: name, branch }));
  };
  return (
    <FieldRow label="Actions">
      <ActionChips actions={actions} onPick={(action) => void pick(action)} />
    </FieldRow>
  );
}

export function NewSessionDialog(props: Readonly<NewSessionDialogProps>): ReactElement {
  const { form, message, setMessage, error, submit, pickAgent, pickCli } = useNewSession(props);
  const keys = useRef({ submit, close: props.onClose });
  keys.current = { submit, close: props.onClose };

  useGlobalEvent('document', 'keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') keys.current.close();
    // Enter starts with Cmd/Ctrl alone: the first message and the settings take a plain one.
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) keys.current.submit();
  });

  const heading = form.agentId ? 'New session' : `New ${runtimeLabel(form.model.runtime)} Session`;
  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog" role="dialog" aria-modal="true">
        <h3>
          {heading} — {shortProjectPath(props.project.projectPath)}
        </h3>
        <div className="session-config-fields">
          <AgentSelect agents={props.agents} value={form.agentId} onPick={pickAgent} />
          {form.agentId ? <CliSelect label="Runs with" hint="From the agent. Change it here for this session only." clis={props.clis} value={form.model.runtime} onPick={pickCli} /> : null}
          <SessionConfigForm key={form.uid} model={form.model} uid={form.uid} permissionsNote={form.agentId ? undefined : permissionsLine(form.model.runtime, props.own)} />
          <FieldRow label="First message" wide>
            <textarea className="settings-input agp-first-message" rows={3} aria-label="First message" placeholder="Optional" value={message} onChange={(e) => setMessage(e.currentTarget.value)} />
          </FieldRow>
          <ActionsRow agentId={form.agentId} project={props.project} onPrompt={setMessage} />
        </div>
        <div className="session-config-error" role="alert" hidden={error === null}>
          {error}
        </div>
        <div className="new-session-actions">
          <button type="button" className="new-session-cancel-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button type="button" className="new-session-start-btn" onClick={submit}>
            Start
          </button>
        </div>
      </div>
    </div>
  );
}
