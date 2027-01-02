// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the first steps say (Set up Axiboard), on the computer, on a paired device and on the terminal: the titles, what
// Claude may do without asking, which mode the step selects and what keeps one from being suggested, and the notice said
// once to an install that is in Bypass.
import { versionAtLeast } from './command-catalog-model';
import type { InstallationRow } from './installation';
import { PERMISSION_MODES } from './session-config';

const FIRST_STEPS = {
  title: 'Set up Axiboard',
  agents: { title: 'Agents on this computer', text: 'Axiboard runs the coding agents installed here. One is enough to start.' },
  permissions: {
    title: 'How Claude Code asks',
    text: 'Choose what Claude may do without asking you. It holds for every Claude session Axiboard starts, also those started by other sessions and by scheduled tasks. A folder, a task or an agent can have its own.',
    more: 'The software factory and installs in the background have permissions of their own. You can change this in Settings › CLIs.',
    bypass: 'Nothing checks what Claude does.',
    bypassWhy: 'A mistake, or a text it reads on a web page or in a repository, can delete files or send your data away. Use it only in a container or a virtual machine.',
    suggested: 'suggested',
    notSaved: 'Not saved',
  },
  notifications: { title: 'When Axiboard calls you', text: 'Only while you are not looking at that session.' },
  project: { title: 'Your first project', text: 'A project keeps the sessions, the plan and the notes of one piece of work together, on the folders you choose.' },
} as const;

/** The agents the first step looks for, as src/main/installation/parts.ts names them. */
const FIRST_AGENTS: readonly string[] = ['claude', 'codex', 'opencode'];

/** The setting that holds the mode. */
const PERMISSION_KEY = 'permissionMode';
const SUGGESTED_MODE = 'auto';
const NO_ASKING_MODE = 'bypassPermissions';
/** What Auto takes from 16 February 2027 (https://code.claude.com/docs/en/permission-modes). */
const AUTO_NEEDS = '2.1.345';

/** null is no mode: Claude Code's own setting. */
type Mode = string | null;

interface ModeChoice {
  value: Mode;
  label: string;
  desc?: string;
}

const MODE_CHOICES: readonly ModeChoice[] = [
  { value: SUGGESTED_MODE, label: 'Auto', desc: 'A second model checks most commands and network use, and blocks what looks risky. Few questions. It can be wrong, and it can push to your repository.' },
  { value: 'default', label: 'Manual', desc: 'Claude asks before most edits, commands and network use. Work with nobody at the computer stops at the first question.' },
  { value: 'acceptEdits', label: 'Accept edits', desc: 'Claude edits files in the folder by itself, and asks before most commands. Work with nobody at the computer stops there too.' },
  { value: NO_ASKING_MODE, label: 'Bypass', desc: 'Claude does everything without asking.' },
];

/** The box at the foot of the projects list. */
const BYPASS_NOTICE = {
  title: 'Claude runs in Bypass mode',
  text: 'It runs every command and changes every file without asking. New installs of Axiboard used to start this way, so you may not have chosen it. Nothing has changed.',
  keep: 'Keep Bypass',
  review: 'Review…',
} as const;

const isMode = (value: unknown): value is Mode => value === null || typeof value === 'string';

/** What keeps a mode from being suggested; nothing while it is not known. */
function noteOn(claude: InstallationRow | undefined): string {
  if (claude?.state === 'fix') return 'Claude Code was not found on this computer, or does not start. Your choice will hold once it works.';
  const { version } = claude ?? {};
  if (versionAtLeast(version, AUTO_NEEDS) !== false) return '';
  return `From 16 February 2027 Auto needs Claude Code ${AUTO_NEEDS} or newer, and this computer has ${version}. Update it before you choose Auto.`;
}

/** The four, and the mode there was when the steps opened if it is another one of the settings'. */
function choicesWith(mode: Mode | undefined): readonly ModeChoice[] {
  const isListed = mode === undefined || MODE_CHOICES.some(({ value }) => value === mode);
  return isListed ? MODE_CHOICES : [...MODE_CHOICES, ...PERMISSION_MODES.filter(({ value }) => value === mode)];
}

const nameOfMode = (mode: Mode): string => [...MODE_CHOICES, ...PERMISSION_MODES].find(({ value }) => value === mode)?.label ?? String(mode);

interface PermissionAsked {
  /** The mode as the settings have it saved. */
  readonly saved: unknown;
  /** What the user picked on the step; undefined until they do. */
  readonly chosen: Mode | undefined;
  /** The steps opened by themselves, which is the only time a mode is suggested. */
  readonly isFirstTime: boolean;
  /** noteOn: with one, nothing is suggested. */
  readonly note: string;
}

interface PermissionNow {
  /** What holds: without a mode saved Claude Code's own setting does. */
  readonly current: Mode;
  /** The first start with none saved: the step is not set yet. */
  readonly isToChoose: boolean;
  /** Undefined when none is selected. */
  readonly picked: Mode | undefined;
}

function permissionNow({ saved, chosen, isFirstTime, note }: PermissionAsked): PermissionNow {
  const kept = isMode(saved) ? saved : undefined;
  const current = kept ?? null;
  const isToChoose = isFirstTime && kept === undefined;
  const suggested = note ? undefined : SUGGESTED_MODE;
  const atFirst = isToChoose ? suggested : current;
  return { current, isToChoose, picked: chosen === undefined ? atFirst : chosen };
}

export type { Mode, ModeChoice, PermissionNow };

export { FIRST_STEPS, FIRST_AGENTS, PERMISSION_KEY, SUGGESTED_MODE, NO_ASKING_MODE, BYPASS_NOTICE, isMode, noteOn, choicesWith, nameOfMode, permissionNow };
