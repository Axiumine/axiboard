// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue in…": a new session, of the same CLI or another, that carries on the work of
// this one and may read it (src/main/app/handoff-wiring.ts). The same overlay, classes and
// keys as the other session dialogs (dialogs.tsx), and the same backdrop rule.
// The launch is the caller's: this module imports nothing of the app shell.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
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

/** Starts the new session (app/shell/open-session.ts, launchNewSession). */
export type LaunchContinuation = (place: { projectPath: string; projectId: string | null; trackId: string | null }, options: Values) => unknown;

interface Cli {
  id: string;
  label: string;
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
  clis: Cli[];
  /** The folder's effective settings. */
  defaults: Values;
  launch: LaunchContinuation;
  /** The CLI picked when the window opens; the old session's when undefined. */
  cli: string | undefined;
  onClose: () => void;
}

const formFor = (runtime: string, defaults: Values): { uid: number; model: FormModel } => ({ uid: nextFormUid(), model: new FormModel({ runtime, defaults, without: WITHOUT }) });

/** The options of the new session: what the form says, in the old session's folder. */
function optionsOf(model: FormModel, prompt: string, sessionId: string): Values {
  // The folder's defaults put them back.
  const options = Object.fromEntries(Object.entries(model.getOptions()).filter(([key]) => !WITHOUT.includes(key)));
  return { ...options, runtime: model.runtime, initialPrompt: prompt, continueFrom: sessionId };
}

/** A row under the settings: its label over what it shows. */
function WideRow({ label, children }: Readonly<{ label: string; children: ReactElement }>): ReactElement {
  return (
    <div className="settings-field settings-field-wide">
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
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
function useStart({ sessionId, launch, plan, onClose }: ContinueDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const cancelled = useRef(false);

  const cancel = (): void => {
    cancelled.current = true;
    onClose();
  };

  const start = async (model: FormModel, instructions: string): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    try {
      const options = optionsOf(model, composeContinuationPrompt(plan.head, instructions), sessionId);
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

function AgentField({ select, value, clis, onPick }: Readonly<{ select: RefObject<HTMLSelectElement | null>; value: string; clis: Cli[]; onPick: (runtime: string) => void }>): ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">Agent</span>
      </div>
      <div className="settings-field-control">
        <select ref={select} className="settings-select" aria-label="Agent" value={value} onChange={(e) => onPick(e.currentTarget.value)}>
          {clis.map((cli) => (
            <option key={cli.id} value={cli.id}>
              {cli.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function ContinueDialog(props: Readonly<ContinueDialogProps>): ReactElement {
  const { plan, clis, defaults } = props;
  const first = props.cli ?? plan.cli;
  const [form, setForm] = useState(() => formFor(present(clis.find((cli) => cli.id === first) ?? clis[0], 'CLI').id, defaults));
  const [instructions, setInstructions] = useState(DEFAULT_INSTRUCTIONS);
  const { error, start, cancel } = useStart(props);
  const submit = (): void => {
    void start(form.model, instructions);
  };
  // Out of what opened the window, where a plain Enter would press it again: the status bar's button stays on screen.
  const agent = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => {
    agent.current?.focus();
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
          <AgentField select={agent} value={form.model.runtime} clis={clis} onPick={(runtime) => setForm(formFor(runtime, defaults))} />
          <WideRow label="Instructions">
            <textarea className="settings-input" rows={4} maxLength={4000} aria-label="Instructions" value={instructions} onChange={(e) => setInstructions(e.currentTarget.value)} />
          </WideRow>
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

/** The CLIs that are switched on; the old session's own when there is no list. */
async function clisFor(old: string): Promise<Cli[]> {
  const list = await window.api.getHarnesses().catch(() => []);
  const enabled = list.filter((cli) => cli.enabled);
  return enabled.length ? enabled : [{ id: old, label: harnessLabel(old) }];
}

/** Asks what to continue `sessionId` with (`cli` picked first), then starts it through `launch`. */
export async function openContinueDialog(sessionId: string, launch: LaunchContinuation, cli?: string): Promise<void> {
  const plan = await window.api.planHandoff(sessionId);
  if ('error' in plan) {
    alertOnTarget(plan.error);
    return;
  }
  const [defaults, clis] = await Promise.all([window.api.getEffectiveSettings(plan.projectPath), clisFor(plan.cli)]);
  openInBody((close) => <ContinueDialog sessionId={sessionId} plan={plan} clis={clis} defaults={defaults} launch={launch} cli={cli} onClose={close} />);
}
