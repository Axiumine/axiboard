// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permissions the user chose last in the New session dialog. They go in the global settings, where every start reads
// them: the next sessions, the scheduled tasks, the night. A folder with permissions of its own keeps them. Only the user
// writes them, with Start in that dialog: no session, task, phone or other app comes here.
import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES, own, type Choice } from '../../../../shared/src/session-config';
import { fieldsOf } from '../../../common/unknown-values';
import { reportError } from '../../app/report-error';
import type { FormModel, Values } from '../session-config-form/form-model';

/** The permissions of each CLI that are a setting. OpenCode has none: there a choice holds for its session. */
const FIELDS: Readonly<Record<string, readonly string[]>> = { claude: ['permissionMode'], codex: ['codexSandbox', 'codexApproval'] };
const fieldsFor = (cli: string): readonly string[] => FIELDS[cli] ?? [];

const SKIP = 'dangerouslySkipPermissions';
/**
 * What skips every check, as the settings say it. Its own key is no setting, and is one for the three CLIs: saved, it
 * would reach the other two.
 */
const SKIPPED: Readonly<Record<string, Values>> = { claude: { permissionMode: 'bypassPermissions' }, codex: { codexSandbox: 'danger-full-access', codexApproval: 'never' } };

/**
 * What the user changed of the permissions since the form opened, as the settings say it; null when nothing. `folder` is
 * what the folder has of its own.
 */
export function chosenPermissions({ runtime, initial, values }: Pick<FormModel, 'runtime' | 'initial' | 'values'>, folder: Values): Values | null {
  const fields = fieldsFor(runtime);
  const isChanged = (key: string): boolean => values[key] !== initial[key];
  const isSkipChanged = isChanged(SKIP);
  if (values[SKIP] === true) return isSkipChanged ? (SKIPPED[runtime] ?? null) : null;
  // With the skip put away, what holds is what the form shows of each. What the folder has of its own shows too, and is no
  // choice until the user changes it: saved, the folder's Full Access would reach every other one.
  const chosen = fields.filter((key) => isChanged(key) || (isSkipChanged && !own(folder, key)));
  return chosen.length ? Object.fromEntries(chosen.map((key) => [key, values[key]])) : null;
}

/** Saves them; the session starts whatever comes of it. */
export async function saveLastPermissions(chosen: Values | null): Promise<void> {
  if (!chosen) return;
  try {
    const answer = await window.api.patchSetting('global', chosen);
    if (!answer?.ok) throw new Error(answer?.error ?? 'no answer');
  } catch (error) {
    reportError('step', error, 'save the last permissions');
  }
}

/** The settings of a folder: those that hold there, and those it has of its own. */
export interface FolderSettings {
  effective: Values;
  own: Values;
}

export async function readFolderSettings(projectPath: string): Promise<FolderSettings> {
  const [effective, saved] = await Promise.all([window.api.getEffectiveSettings(projectPath), window.api.getSetting(`project:${projectPath}`)]);
  return { effective: fieldsOf(effective), own: fieldsOf(saved) };
}

const CHANGED_HERE = 'If you change it here, it holds for this session and for new sessions in other folders.';

/** What the form says of where a change goes; nothing for a CLI whose permissions are no setting. */
export function permissionsLine(cli: string, folder: Values): string | undefined {
  const fields = fieldsFor(cli);
  if (!fields.length) return undefined;
  const kept = fields.filter((key) => own(folder, key));
  const it = fields.length > 1 ? ['these', 'them'] : ['it', 'it'];
  if (!kept.length) return `If you change ${it[0]}, your next sessions start with ${it[1]} too, and so do scheduled tasks and night work.`;
  if (cli === 'claude') return `This folder has a mode of its own. ${CHANGED_HERE}`;
  if (kept.length === fields.length) return 'This folder has permissions of its own. If you change them here, they hold for this session and for new sessions in other folders.';
  const [keeps, other] = kept[0] === 'codexSandbox' ? ['a sandbox', 'approval'] : ['an approval', 'sandbox'];
  return `This folder has ${keeps} of its own. ${CHANGED_HERE} The ${other} holds for your next sessions here too.`;
}

const labelOf = (choices: readonly Choice[], value: unknown): string => (typeof value === 'string' && value ? (choices.find((choice) => choice.value === value)?.label ?? '') : '');

/** The permissions a session of this CLI starts with; '' when the CLI's own settings say them, which are not known here. */
function permissionWords(cli: string, effective: Values): string {
  if (cli === 'claude') return labelOf(PERMISSION_MODES, effective.permissionMode);
  if (cli !== 'codex') return '';
  const sandbox = labelOf(CODEX_SANDBOX_MODES, effective.codexSandbox);
  const approval = labelOf(CODEX_APPROVAL_POLICIES, effective.codexApproval);
  return approval ? `${sandbox || 'Default'}, ${approval}` : sandbox;
}

/** What a row that starts a CLI says of it: its permissions, and whether they are the folder's own. */
export function startWords(cli: string, folder: FolderSettings): string {
  const words = permissionWords(cli, folder.effective);
  return words && fieldsFor(cli).some((key) => own(folder.own, key)) ? `${words} · this folder` : words;
}

/** The words of each CLI in a folder, for the rows of a menu: read once, when the first asks; none when they cannot be. */
export function modesOf(projectPath: string): (cli: string) => Promise<string> {
  let read: Promise<FolderSettings | null> | undefined;
  return async (cli) => {
    read ??= readFolderSettings(projectPath).catch(() => null);
    const folder = await read;
    return folder ? startWords(cli, folder) : '';
  };
}
