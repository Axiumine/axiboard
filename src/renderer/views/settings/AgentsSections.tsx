// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs sections of the Settings form (SettingsForm.tsx): the CLIs pane
// of the global settings, or the whole page of a folder's.
import { UnattendedSettingsSection } from '../unattended/UnattendedSettings';
import * as SessionConfig from '../../../../shared/src/session-config';
import * as SettingsModel from '../../../../shared/src/settings-model';
import { Field, HarnessRow, Toggle, selectedValue, useCtx } from './fields';
import { OtherClisSection } from './OtherClisSection';
import { WhoWorksSection } from './WhoWorksSection';

/** Sessions that start sessions: whether they may, how far, and what they may read of each other. A folder sets only the first. */
function AgentSessionsSection() {
  const { d, fieldValue, usesGlobal } = useCtx();
  return (
    <div className="settings-section">
      <div className="settings-section-title">Sessions started by sessions</div>
      <Field name="agentSessions" label="Let sessions start other sessions" description="Sessions get Axiboard's tools to start sessions in your projects, read them and message them.">
        <Toggle id="sv-agent-sessions" on={!!fieldValue('agentSessions')} disabled={usesGlobal('agentSessions')} />
      </Field>
      {d.isProject ? null : (
        <>
          <Field slot="agentSessionsMaxChildren" label="Most sessions one session can start" description="Counts every session it has started, including those that have ended.">
            <input type="number" className="settings-input settings-input-compact" id="sv-agent-sessions-max-children" min="1" max="1000" defaultValue={String(fieldValue('agentSessionsMaxChildren'))} />
          </Field>
          <Field slot="agentSessionsMaxDepth" label="Most levels of sessions started by sessions" description="With 1, a session started by another session cannot start more.">
            <input type="number" className="settings-input settings-input-compact" id="sv-agent-sessions-max-depth" min="1" max="1000" defaultValue={String(fieldValue('agentSessionsMaxDepth'))} />
          </Field>
          <Field slot="agentSessionsMaxRunning" label="Most sessions started by sessions running at once" description="Across all projects. Sessions you start yourself do not count.">
            <input type="number" className="settings-input settings-input-compact" id="sv-agent-sessions-max-running" min="1" max="1000" defaultValue={String(fieldValue('agentSessionsMaxRunning'))} />
          </Field>
          <Field slot="agentSessionsQuotaPercent" label="Usage at which sessions start no more sessions (%)" description="Percent of the 5-hour or weekly limit of the account the new session would use. 0 turns this off. Sessions you start yourself are never held.">
            <input type="number" className="settings-input settings-input-compact" id="sv-agent-sessions-quota" min="0" max="100" defaultValue={String(fieldValue('agentSessionsQuotaPercent'))} />
          </Field>
          <Field slot="agentSessionsRead" label="What sessions can read of other sessions" description="What was said in them, and what their agents tell you. A session always sees the names and the state of those of its project.">
            <select
              className="settings-select"
              id="sv-agent-sessions-read"
              defaultValue={selectedValue(
                SettingsModel.SESSION_READ_CHOICES.map((c) => String(c.value)),
                fieldValue('agentSessionsRead'),
              )}
            >
              {SettingsModel.SESSION_READ_CHOICES.map((c) => (
                <option key={String(c.value)} value={String(c.value)}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field slot="agentSessionsGuard" label="Hold dangerous commands in Claude sessions started by sessions" description="Checks the shell commands (Bash and PowerShell) of Claude sessions only. Codex and OpenCode sessions started by sessions are not checked.">
            <Toggle id="sv-agent-sessions-guard" on={!!fieldValue('agentSessionsGuard')} />
          </Field>
          <Field slot="agentSessionsForbid" label="Commands to hold (one regular expression per line; empty for the built-in list)" wide description="Start an exception with !, a comment with #.">
            <textarea className="settings-input sv-rules" id="sv-agent-sessions-forbid" rows={6} maxLength={8000} spellCheck={false} defaultValue={textOf(fieldValue('agentSessionsForbid'))}></textarea>
          </Field>
        </>
      )}
    </div>
  );
}

/** Which CLIs there are, those the user added, and which of them does what: the last two for the global settings only. */
function CliSections() {
  const { d, fields } = useCtx();
  return (
    <>
      {d.harnesses.length ? (
        <div className="settings-section">
          <div className="settings-section-title">CLI Agents</div>
          {d.harnesses.map((h) => (
            <HarnessRow key={h.id} harness={h} />
          ))}
        </div>
      ) : null}
      {d.isProject ? null : (
        <>
          <OtherClisSection />
          <WhoWorksSection settings={d.current} harnesses={d.harnesses} fields={fields} />
        </>
      )}
    </>
  );
}

/** Not a type guard on purpose: the value stays unknown, which String() takes as it is. */
const isUnset = (value: unknown): boolean => value === undefined || value === null;

/** The text of a setting's value: empty with no value anywhere. */
const textOf = (value: unknown) => (isUnset(value) ? '' : String(value));

/** The text a setting's field shows. */
function useText() {
  const { fieldValue } = useCtx();
  return (name: string) => textOf(fieldValue(name));
}

function PermissionModeSelect() {
  const { fieldValue, usesGlobal: off } = useCtx();
  const modes: readonly { value: string | null; label: string }[] = SessionConfig.PERMISSION_MODES;
  return (
    <select
      className="settings-select"
      id="sv-perm-mode"
      disabled={off('permissionMode')}
      defaultValue={selectedValue(
        modes.filter((m) => m.value !== null).map((m) => String(m.value)),
        fieldValue('permissionMode'),
      )}
    >
      {modes.map(({ value, label }) => (
        <option key={value} value={value ?? ''}>
          {label}
        </option>
      ))}
    </select>
  );
}

function ClaudeOptions() {
  const { fieldValue, usesGlobal: off } = useCtx();
  const str = useText();
  return (
    <div className="settings-section">
      <div className="settings-section-title">Claude CLI Options</div>
      <Field
        name="permissionMode"
        label="Permission Mode"
        description={
          <>
            Permission mode passed to the <code>claude</code> command
          </>
        }
      >
        <PermissionModeSelect />
      </Field>
      <Field name="worktree" label="Worktree" description="Enable worktree for new sessions">
        <Toggle id="sv-worktree" on={!!fieldValue('worktree')} disabled={off('worktree')} />
      </Field>
      <Field name="worktreeName" label="Worktree Name" description="Custom name for worktree branches">
        <input type="text" className="settings-input" id="sv-worktree-name" placeholder="auto" defaultValue={str('worktreeName')} disabled={off('worktreeName')} style={{ width: '140px' }} />
      </Field>
      <Field name="chrome" label="Chrome" description="Enable Chrome browser automation">
        <Toggle id="sv-chrome" on={!!fieldValue('chrome')} disabled={off('chrome')} />
      </Field>
      <Field name="addDirs" label="Additional Directories" wide description="Extra directories to include in Claude sessions">
        <input type="text" className="settings-input" id="sv-add-dirs" placeholder="/path/to/dir1, /path/to/dir2" defaultValue={str('addDirs')} disabled={off('addDirs')} />
      </Field>
    </div>
  );
}

/** A list of codex's choices, showing the value of the setting `name`. */
function CodexSelect({ id, name, choices }: Readonly<{ id: string; name: string; choices: readonly { value: string; label: string }[] }>) {
  const { fieldValue, usesGlobal: off } = useCtx();
  return (
    <select
      className="settings-select"
      id={id}
      disabled={off(name)}
      defaultValue={selectedValue(
        choices.map((m) => m.value),
        fieldValue(name),
      )}
    >
      {choices.map((m) => (
        <option key={m.value} value={m.value}>
          {m.label}
        </option>
      ))}
    </select>
  );
}

function CodexOptions() {
  const { usesGlobal: off } = useCtx();
  const str = useText();
  const sandbox = SessionConfig.CODEX_SANDBOX_MODES.map((m) => ({ value: String(m.value), label: m.label }));
  const approval = SessionConfig.CODEX_APPROVAL_POLICIES.map((m) => ({ value: String(m.value), label: m.label }));
  return (
    <div className="settings-section">
      <div className="settings-section-title">Codex CLI Options</div>
      <Field
        name="codexSandbox"
        label="Sandbox"
        description={
          <>
            What <code>codex</code> is allowed to touch. Leave on Default to use codex's own config.
          </>
        }
      >
        <CodexSelect id="sv-codex-sandbox" name="codexSandbox" choices={sandbox} />
      </Field>
      <Field name="codexApproval" label="Approval" description="When codex stops to ask before running a command">
        <CodexSelect id="sv-codex-approval" name="codexApproval" choices={approval} />
      </Field>
      <Field
        name="codexModel"
        label="Model"
        description={
          <>
            Passed as <code>--model</code>; blank uses codex's default
          </>
        }
      >
        <input type="text" className="settings-input" id="sv-codex-model" placeholder="default" defaultValue={str('codexModel')} disabled={off('codexModel')} style={{ width: '140px' }} />
      </Field>
    </div>
  );
}

function LaunchOptions() {
  const { usesGlobal: off } = useCtx();
  const str = useText();
  return (
    <div className="settings-section">
      <div className="settings-section-title">Session Launch</div>
      <Field name="preLaunchCmd" label="Pre-launch Command" wide description={'Prepended to the claude command (e.g. "aws-vault exec profile --")'}>
        <input type="text" className="settings-input" id="sv-pre-launch" placeholder="e.g. aws-vault exec profile --" defaultValue={str('preLaunchCmd')} disabled={off('preLaunchCmd')} />
      </Field>
    </div>
  );
}

/** The quota reserve and the rest are the computer's, not a project's. */
function AwaySettings() {
  const { d } = useCtx();
  return d.isProject ? null : <UnattendedSettingsSection />;
}

export function AgentsSections() {
  return (
    <>
      <CliSections />
      <ClaudeOptions />
      <CodexOptions />
      <LaunchOptions />
      <AgentSessionsSection />
      <AwaySettings />
    </>
  );
}
