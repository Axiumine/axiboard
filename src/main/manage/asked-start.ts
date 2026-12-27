// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that starts only after the user has read the whole of it and said
// yes: where it would run and with what, in words, and a seal that tells
// whether it is still the one they read. An app outside Axiboard asks for one
// (external/client-sessions.ts), and so does the voice (voice/voice-sessions.ts).

import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, fieldsFor, PERMISSION_MODES } from '../../../shared/src/session-config';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { present } from '../../common/present';
import type { ControlDeps } from '../main-types';
import { refuse } from '../session-control-messages';
import type { Cli, Project } from '../session-control-types';
import { CLI_NAMES, launchOptions } from '../session-starts';
import { MODEL_OPTIONS } from '../start-choice';
import { quoted, visible } from './confirm-text';

export type FolderSettings = ReturnType<ControlDeps['settingsFor']>;

/** What would be started. */
export interface AskedStart {
  project: Project;
  folder: string;
  cli: Cli;
  options: Record<string, unknown>;
}

interface Asked {
  project: Project;
  model: string | undefined;
  effort: string | undefined;
  /** The CLI, and the settings its options come from; it ends the call where who asks may start none. */
  choose: (settings: FolderSettings) => { cli: Cli; settings: FolderSettings };
}

export const CHANGED = 'The settings of the folder changed after the user was asked, so nothing was started. Ask again to show the user what they are now.';

/** Said in a line of their own, or of no use to who reads the question. */
const TOLD_APART = new Set(['permissionMode', 'dangerouslySkipPermissions', 'mcpEmulation', 'codexSandbox', 'codexApproval']);

/** Where it would run and with what, or the call ends. */
export function askedStart(host: Pick<ControlDeps, 'projects' | 'settingsFor' | 'isCliEnabled'>, { project, model, effort, choose }: Asked): AskedStart {
  if (project.status === 'done') refuse('This project is closed: only the user can open it again.');
  const { target, error } = host.projects.resolveScheduleContext({ projectId: project.id, trackId: null });
  if (error) refuse(error);
  const { cli, settings } = choose(host.settingsFor(target.projectPath));
  if (!host.isCliEnabled(cli)) refuse(`${CLI_NAMES[cli]} is turned off in Axiboard's settings.`);
  const named = { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) };
  return { project, folder: target.projectPath, cli, options: launchOptions(cli, settings, named) };
}

/** What of it the user was shown: it must still be so when it is started. The rest of a project's row (its star, its icon) may change. */
export const sealOf = ({ project: { id, name }, folder, cli, options }: AskedStart): string => JSON.stringify([id, name, folder, cli, options]);

const isOn = (value: unknown): boolean => value !== undefined && value !== null && value !== '' && value !== false;
const inWords = (value: unknown): string => (value === true ? 'yes' : visible(String(value)));

type Choices = readonly { value: string | null; label: string; desc?: string }[];
function choiceInWords(choices: Choices, value: unknown): string {
  const { label, desc } = present(
    choices.find((choice) => (choice.value ?? '') === (value ?? '')),
    'choice of a permission',
  );
  return `${label}: ${desc}`;
}

/** What the session may do without asking, in the words of the settings. */
function permissionsOf({ cli, options }: AskedStart): string {
  const { dangerouslySkipPermissions, permissionMode, codexSandbox, codexApproval } = options;
  if (dangerouslySkipPermissions === true || permissionMode === 'bypassPermissions') return 'ALL SKIPPED: it runs every command and changes every file without asking';
  if (cli === 'claude') return choiceInWords(PERMISSION_MODES, permissionMode);
  if (cli === 'opencode') return "Default: OpenCode's own rules";
  return `Sandbox ${choiceInWords(CODEX_SANDBOX_MODES, codexSandbox)}. Approval ${choiceInWords(CODEX_APPROVAL_POLICIES, codexApproval)}`;
}

/** All of a session that is to be started, for the user to read before the yes. */
export function detailsOf(start: AskedStart, prompt: string, name?: string): ConfirmationDetail[] {
  const { project, folder, cli, options } = start;
  const { model, effort } = MODEL_OPTIONS[cli];
  const others = fieldsFor(cli).filter(({ key }) => !TOLD_APART.has(key) && key !== model && key !== effort && isOn(options[key]));
  return [
    { label: 'CLI', value: CLI_NAMES[cli] },
    { label: 'Project', value: quoted(project.name) },
    { label: 'Folder', value: visible(folder) },
    ...(name === undefined ? [] : [{ label: 'Name', value: name }]),
    { label: 'Model', value: isOn(options[model]) ? inWords(options[model]) : `${CLI_NAMES[cli]}'s default` },
    ...(isOn(options[effort]) ? [{ label: 'Effort', value: inWords(options[effort]) }] : []),
    { label: 'Permissions', value: permissionsOf(start) },
    ...others.map(({ key, label = key }) => ({ label, value: inWords(options[key]) })),
    { label: 'Prompt', value: visible(prompt) },
  ];
}

export const titleOf = ({ cli }: AskedStart): string => `Start ${cli === 'opencode' ? 'an' : 'a'} ${CLI_NAMES[cli]} session`;
