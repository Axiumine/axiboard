// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue in…": a new session, of the same CLI or another, that carries on the work of
// this one and may read it (src/main/app/handoff-wiring.ts). The same overlay, classes and
// keys as the other session dialogs (dialogs.tsx), and the same backdrop rule.
// The launch is the caller's: this module imports nothing of the app shell.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { composeContinuationPrompt, DEFAULT_INSTRUCTIONS } from '../../../common/handoff-prompt';
import type { HandoffPlan } from '../../../common/ipc/handoff-answers';
import { present } from '../../../common/present';
import { messageOf } from '../../../common/unknown-values';
import { alertOnTarget } from '../../ui/overlay-target';
import { harnessLabel } from '../../ui/utils';
import { FormModel } from '../session-config-form/form-model';
import type { Values } from '../session-config-form/form-model';
import { nextFormUid, SessionConfigForm } from '../session-config-form/SessionConfigForm';
import { useGlobalEvent } from '../sidebar/owner-document';
import { openInBody } from './open-in-body';
import { AgentSelect, CliSelect, FieldRow, formDefaultsOf, sessionOptionsOf, switchedOnClis, type CliChoice } from './agent-fields';
import { readStartableAgents } from '../agent-profiles/agent-start';

/** Starts the new session (app/shell/open-session.ts, launchNewSession). */
export type LaunchContinuation = (place: { projectPath: string; projectId: string | null; trackId: string | null }, options: Values) => unknown;

export interface Picked {
  cli?: string | undefined;
  agentId?: string | undefined;
}

/** The new session works in the old one's folder: a new worktree would not have its uncommitted changes. */
const WITHOUT = ['worktree', 'worktreeName'];

/** Who gets what the new session reads. */
const PROVIDERS = new Map([
  ['claude', 'Anthropic'],
  ['codex', 'OpenAI'],
  ['opencode', 'the provider of the OpenCode model'],
]);

interface ContinueDialogProps {
  sessionId: string;
  plan: HandoffPlan;
  clis: CliChoice[];
  /** The folder's effective settings. */
  defaults: Values;
  launch: LaunchContinuation;
  /** What is picked when the window opens: the old session's CLI and agent when undefined. */
  picked: Picked;
  agents: readonly AgentProfileRow[];
  onClose: () => void;
}

interface Form {
  agent: AgentProfileRow | undefined;
  uid: number;
  model: FormModel;
}

/** The form of a CLI, with the choices of the agent when there is one. */
function formFor({ plan, clis, defaults, agents }: ContinueDialogProps, agentId: string, cli: string | undefined): Form {
  const agent = agents.find((one) => one.id === agentId);
  // With no CLI asked for there is an agent, which brings its own.
  const wanted = cli ?? agent?.cli;
  const runtime = present(clis.find((one) => one.id === wanted) ?? clis[0], 'CLI').id;
  const model = new FormModel({ runtime, defaults: formDefaultsOf(agent, runtime, defaults, plan.projectId), without: WITHOUT });
  return { agent, uid: nextFormUid(), model };
}

/** The options of the new session: what the form says, in the old session's folder. */
function optionsOf({ model, agent }: Form, folder: Values, continued: { prompt: string; sessionId: string }): Values {
  // The folder's defaults put them back.
  const options = Object.fromEntries(Object.entries(sessionOptionsOf(model, agent, folder)).filter(([key]) => !WITHOUT.includes(key)));
  return { ...options, initialPrompt: continued.prompt, continueFrom: continued.sessionId };
}

function Notes({ plan, cli }: Readonly<{ plan: HandoffPlan; cli: string }>): ReactElement {
  return (
    <div className="continue-notes">
      {plan.running ? <p className="continue-warning">The old session is still running in this folder. Stop it first so two agents do not edit the same files.</p> : null}
      <p>The new session can read this conversation, including what its tools read and answered. A copy of the messages is saved on this computer for up to 30 days.</p>
      {cli !== plan.cli || cli === 'opencode' ? <p>What it reads is sent to {PROVIDERS.get(cli) ?? harnessLabel(cli)}.</p> : null}
    </div>
  );
}

function Foot({ error, onCancel, onStart }: Readonly<{ error: string | null; onCancel: () => void; onStart: () => void }>): ReactElement {
  return (
    <div className="continue-foot">
      <div className="session-config-error" role="alert" hidden={error === null}>
        {error}
      </div>
      <div className="new-session-actions">
        <button type="button" className="new-session-cancel-btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="new-session-start-btn" onClick={onStart}>
          Start
        </button>
      </div>
    </div>
  );
}

/** Start: the copy of the conversation is written, then the session is started. Cancel before that starts nothing. */
function useStart({ sessionId, launch, plan, defaults, onClose }: ContinueDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const cancelled = useRef(false);

  const cancel = (): void => {
    cancelled.current = true;
    onClose();
  };

  const start = async (form: Form, instructions: string): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    try {
      const options = optionsOf(form, defaults, { prompt: composeContinuationPrompt(plan.head, instructions), sessionId });
      const written = await window.api.writeHandoff(sessionId);
      if (cancelled.current) return;
      if ('error' in written) {
        setError(written.error);
        return;
      }
      onClose();
      const { projectPath, projectId, trackId } = plan;
      launch({ projectPath, projectId, trackId }, options);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      busy.current = false;
    }
  };

  return { error, start, cancel };
}

/** The agent and the CLI picked: another agent brings its CLI, another CLI keeps the agent. */
function useForm(props: ContinueDialogProps) {
  const { picked, plan, agents } = props;
  const [form, setForm] = useState(() => {
    const agentId = picked.agentId ?? plan.agentProfileId ?? '';
    // An agent asked for brings its own CLI; the old session's agent goes on in the old one's.
    const own = picked.agentId && agents.some((agent) => agent.id === picked.agentId) ? undefined : plan.cli;
    return formFor(props, agentId, picked.cli ?? own);
  });
  const pickAgent = (id: string): void => setForm(formFor(props, id, id ? undefined : form.model.runtime));
  const pickCli = (cli: string): void => setForm(formFor(props, form.agent?.id ?? '', cli));
  return { form, pickAgent, pickCli };
}

function ContinueDialog(props: Readonly<ContinueDialogProps>): ReactElement {
  const { plan, clis, agents } = props;
  const { form, pickAgent, pickCli } = useForm(props);
  const [instructions, setInstructions] = useState(DEFAULT_INSTRUCTIONS);
  const { error, start, cancel } = useStart(props);
  const submit = (): void => {
    void start(form, instructions);
  };
  // Out of what opened the window, where a plain Enter would press it again: the status bar's button stays on screen.
  const first = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => {
    first.current?.focus();
  }, []);
  const keys = useRef({ submit, cancel });
  keys.current = { submit, cancel };

  useGlobalEvent('document', 'keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') keys.current.cancel();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) keys.current.submit();
  });

  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog continue-dialog" role="dialog" aria-modal="true">
        <h3>Continue session — {plan.title}</h3>
        <div className="session-config-fields">
          <AgentSelect agents={agents} value={form.agent?.id ?? ''} onPick={pickAgent} />
          <CliSelect label="CLI" select={first} value={form.model.runtime} clis={clis} onPick={pickCli} />
          <FieldRow label="Instructions" wide>
            <textarea className="settings-input" rows={4} maxLength={4000} aria-label="Instructions" value={instructions} onChange={(e) => setInstructions(e.currentTarget.value)} />
          </FieldRow>
        </div>
        <Notes plan={plan} cli={form.model.runtime} />
        <div className="session-config-fields">
          <SessionConfigForm key={form.uid} model={form.model} uid={form.uid} />
        </div>
        <details className="continue-added">
          <summary>Added before your instructions</summary>
          <div className="continue-head">{plan.head}</div>
        </details>
        <Foot error={error} onCancel={cancel} onStart={submit} />
      </div>
    </div>
  );
}

/** Asks what to continue `sessionId` with (`picked` first), then starts it through `launch`. */
export async function openContinueDialog(sessionId: string, launch: LaunchContinuation, picked: Picked = {}): Promise<void> {
  const plan = await window.api.planHandoff(sessionId);
  if ('error' in plan) {
    alertOnTarget(plan.error);
    return;
  }
  const [defaults, clis, agents] = await Promise.all([window.api.getEffectiveSettings(plan.projectPath), switchedOnClis({ id: plan.cli, label: harnessLabel(plan.cli) }), readStartableAgents()]);
  openInBody((close) => <ContinueDialog sessionId={sessionId} plan={plan} clis={clis} agents={agents} defaults={defaults} launch={launch} picked={picked} onClose={close} />);
}
