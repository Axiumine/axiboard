// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permissions a start gets, for a form to tell before it happens, and what it says of them where work with nobody at
// the computer is created: when Claude would stop to ask, and when nothing would stop what it does. The lines tell and
// ask nothing: the permissions are the user's choice. src/main/agents/launch-policy.ts decides them at the launch:
// test/start-permissions.test.js checks that the two agree.
import { AGENT_CLIS, agentLaunchOptions } from './agent-profile';
import type { AgentProfileRow } from './agent-profile';
import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES } from './session-config';

type Options = Readonly<Record<string, unknown>>;

interface StartAsked {
  cli: string;
  agent: Pick<AgentProfileRow, 'cli' | 'model' | 'effort' | 'permissions'> | undefined;
  /** The options the session starts with, before the agent's. */
  options: Options;
  /** What a task chose of its own, which goes over the agent's. */
  own?: Options | undefined;
}

const MODES = ['permissionMode', 'codexSandbox', 'codexApproval'] as const;

function startPermissions({ cli, agent, options, own }: StartAsked): Options {
  const on = AGENT_CLIS.find((one) => one === cli);
  const agents = agent && on ? agentLaunchOptions(agent, on) : {};
  // A mode of the agent's puts away a bypass of the folder's.
  const putsAway = MODES.some((key) => agents[key] !== undefined) && { dangerouslySkipPermissions: false };
  return { ...options, ...putsAway, ...agents, ...own };
}

/** With no mode (null) the one of Claude Code's own settings holds, which is not known here: nothing is said of it. */
const ASKING: readonly unknown[] = ['default', 'acceptEdits', 'plan'];

/** Where another mode is chosen when it is the agent's. */
const AGENTS_MODE_HINT = "Choose another mode in the agent's permissions.";

/**
 * Claude in a mode that asks stops at the first question and waits: said before it happens, of the mode the session
 * really gets. null when there is nothing to say. `hint`: where another mode is chosen, when it is not the agent's.
 */
function askingModeNote(start: StartAsked, hint: string): string | null {
  const { cli, agent, own } = start;
  if (cli !== 'claude') return null;
  const isAgents = agent?.permissions.permissionMode !== undefined && own?.['permissionMode'] === undefined;
  const { permissionMode, dangerouslySkipPermissions } = startPermissions(start);
  const mode = PERMISSION_MODES.find(({ value }) => value === permissionMode);
  if (dangerouslySkipPermissions || !mode || !ASKING.includes(mode.value)) return null;
  const where = isAgents ? AGENTS_MODE_HINT : hint;
  return `Claude asks for permission here (${mode.label}). With nobody at the computer, the session waits for you. ${where}`;
}

interface Unchecked {
  line: string;
  /** Nobody is asked and nothing is refused, whatever it does. */
  isFree: boolean;
}

const EVERYTHING = 'it runs everything without asking.';
const labelOf = (choices: readonly { value: string | null; label: string }[], value: string): string => String(choices.find((choice) => choice.value === value)?.label);

function codexUnchecked({ dangerouslySkipPermissions, codexSandbox, codexApproval }: Options): Unchecked | null {
  if (dangerouslySkipPermissions) return { line: `Codex starts in Bypass Approvals and Sandbox: ${EVERYTHING}`, isFree: true };
  if (codexSandbox !== 'danger-full-access') return null;
  const sandbox = labelOf(CODEX_SANDBOX_MODES, codexSandbox);
  if (codexApproval !== 'never') return { line: `Codex starts in ${sandbox}: it runs with no sandbox.`, isFree: false };
  return { line: `Codex starts in ${sandbox}, ${labelOf(CODEX_APPROVAL_POLICIES, codexApproval)}: ${EVERYTHING}`, isFree: true };
}

/** What nothing would stop in a start of this CLI; null when something would. */
function unchecked(start: StartAsked): Unchecked | null {
  const options = startPermissions(start);
  const isSkipping = !!options['dangerouslySkipPermissions'];
  if (start.cli === 'codex') return codexUnchecked(options);
  if (start.cli === 'opencode') return isSkipping ? { line: 'OpenCode starts with Auto-approve Permissions: it does everything that is not denied without asking.', isFree: true } : null;
  if (start.cli !== 'claude' || !(isSkipping || options['permissionMode'] === 'bypassPermissions')) return null;
  return { line: `Claude starts in ${labelOf(PERMISSION_MODES, 'bypassPermissions')}: ${EVERYTHING}`, isFree: true };
}

/**
 * The line on a session that starts by itself with nothing to stop it, of the permissions it really gets; null when
 * something would. `fromOthers`: it starts from a text that others can write, such as a pull request or what a command
 * prints.
 */
function bypassNote(start: StartAsked, fromOthers = false): string | null {
  const found = unchecked(start);
  if (!found) return null;
  return fromOthers && found.isFree ? `${found.line} Others can write what this task starts from, and nothing checks what it does.` : found.line;
}

export type { StartAsked };
export { startPermissions, askingModeNote, bypassNote, AGENTS_MODE_HINT };
