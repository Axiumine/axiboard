// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permission mode of the whole app as it is asked about: the step of the first steps, which modes it offers and which
// one is selected, and the notice said once to an install that is in Bypass. The desktop app and Axiboard Server show both.
import { versionAtLeast } from './command-catalog-model';
import { PERMISSION_MODES } from './session-config';

/** null is no mode: Claude Code's own setting. */
type PermissionMode = string | null;

interface ModeChoice {
  value: PermissionMode;
  label: string;
  desc?: string;
}

const PERMISSION_KEY = 'permissionMode';
const SUGGESTED_MODE = 'auto';
const BYPASS_MODE = 'bypassPermissions';
/** What Auto takes from 16 February 2027 (https://code.claude.com/docs/en/permission-modes). */
const AUTO_NEEDS = '2.1.345';

const STEP_CHOICES: readonly ModeChoice[] = [
  { value: SUGGESTED_MODE, label: 'Auto', desc: 'A second model checks most commands and network use, and blocks what looks risky. Few questions. It can be wrong, and it can push to your repository.' },
  { value: 'default', label: 'Manual', desc: 'Claude asks before most edits, commands and network use. Work with nobody at the computer stops at the first question.' },
  { value: 'acceptEdits', label: 'Accept edits', desc: 'Claude edits files in the folder by itself, and asks before most commands. Work with nobody at the computer stops there too.' },
  { value: BYPASS_MODE, label: 'Bypass', desc: 'Claude does everything without asking.' },
];

const STEP_WORDS = {
  title: 'How Claude Code asks',
  text: 'Choose what Claude may do without asking you. It holds for every Claude session Axiboard starts, also those started by other sessions and by scheduled tasks. A folder, a task or an agent can have its own.',
  warningTitle: 'Nothing checks what Claude does.',
  warningText: 'A mistake, or a text it reads on a web page or in a repository, can delete files or send your data away. Use it only in a container or a virtual machine.',
  foot: 'The software factory and installs in the background have permissions of their own. You can change this in Settings › CLIs.',
  suggested: 'suggested',
  notSaved: 'Not saved',
} as const;

/** The box at the foot of the projects list. */
const BYPASS_NOTICE = {
  title: 'Claude runs in Bypass mode',
  text: 'It runs every command and changes every file without asking. New installs of Axiboard used to start this way, so you may not have chosen it. Nothing has changed.',
  keep: 'Keep Bypass',
  review: 'Review…',
} as const;

const isMode = (value: unknown): value is PermissionMode => value === null || typeof value === 'string';

/** What keeps a mode from being suggested; nothing while it is not known. `claude`: its row of the check. */
function claudeNote(claude: { readonly state?: string; readonly version?: string | undefined } | undefined): string {
  if (claude?.state === 'fix') return 'Claude Code was not found on this computer, or does not start. Your choice will hold once it works.';
  const { version } = claude ?? {};
  if (versionAtLeast(version, AUTO_NEEDS) !== false) return '';
  return `From 16 February 2027 Auto needs Claude Code ${AUTO_NEEDS} or newer, and this computer has ${version}. Update it before you choose Auto.`;
}

/** The four, and the mode there was when the steps opened if it is another one of the settings'. */
function stepChoices(mode: PermissionMode | undefined): readonly ModeChoice[] {
  const isListed = mode === undefined || STEP_CHOICES.some(({ value }) => value === mode);
  return isListed ? STEP_CHOICES : [...STEP_CHOICES, ...PERMISSION_MODES.filter(({ value }) => value === mode)];
}

const modeName = (mode: PermissionMode): string => [...STEP_CHOICES, ...PERMISSION_MODES].find(({ value }) => value === mode)?.label ?? String(mode);

interface PermissionAsked {
  /** The mode as the settings have it saved. */
  readonly saved: unknown;
  /** What the user picked on the step; undefined until they do. */
  readonly chosen: PermissionMode | undefined;
  /** The steps opened by themselves, which is the only time a mode is suggested. */
  readonly isFirstTime: boolean;
  /** claudeNote: with one, nothing is suggested. */
  readonly note: string;
}

interface PermissionNow {
  /** What holds: without a mode saved Claude Code's own setting does. */
  readonly current: PermissionMode;
  /** The first start with none saved: the step is not set yet. */
  readonly isToChoose: boolean;
  /** Undefined when none is selected. */
  readonly picked: PermissionMode | undefined;
}

function permissionNow({ saved, chosen, isFirstTime, note }: PermissionAsked): PermissionNow {
  const kept = isMode(saved) ? saved : undefined;
  const current = kept ?? null;
  const isToChoose = isFirstTime && kept === undefined;
  const suggested = note ? undefined : SUGGESTED_MODE;
  const atFirst = isToChoose ? suggested : current;
  return { current, isToChoose, picked: chosen === undefined ? atFirst : chosen };
}

export type { ModeChoice, PermissionMode, PermissionNow };
export { PERMISSION_KEY, SUGGESTED_MODE, BYPASS_MODE, STEP_WORDS, BYPASS_NOTICE, claudeNote, stepChoices, modeName, permissionNow };
