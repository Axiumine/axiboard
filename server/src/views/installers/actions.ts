// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a pick on an installer does: it asks what must be asked, does it, and says what did not work.
import { appendToLine } from '@axiboard/shared/command-catalog-model';
import { RESTORE_QUESTION, backgroundQuestion, deleteQuestion, runHereQuestion } from '@axiboard/shared/installers-text';
import type { DeviceInstaller, DeviceInstallers } from '@axiboard/shared/remote/dto-installers';
import { existsSync } from 'node:fs';
import type { Link } from '../../link/link';
import type { IntoChat } from '../agent-setup/from-chat';
import type { Dialogs, Navigation } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { cancelInstall, deleteInstaller, insertPrompt, installPrompt, restoreInstallers, runInBackground, runPrompt, saveInstallerSettings, type Wait } from './data';
import { exportInstallers, filePathOf, importInstallers } from './editor-data';
import { installerActions, type InstallerActionId } from './model';
import { editPrompt } from './prompt';
import type { SessionRow } from './session';
import { EXPORT_ID, IMPORT_ID, PROMPT_ID, RESTORE_ID, settingChange, settingPick, settingRows } from './settings';

export interface Tools {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  /** Sends a text to the clipboard of the user's terminal. */
  readonly copy: (text: string) => unknown;
  /** The message box of a session, when the installers were opened from its Chat. */
  readonly chatOf?: (sessionId: string) => IntoChat | null;
}

/** One entry and what it is done with; `session` answers the chosen session, asking for one when there is none. */
export interface EntryJob {
  readonly entry: DeviceInstaller;
  readonly data: DeviceInstallers;
  readonly session: () => Promise<SessionRow | null>;
  readonly wait?: Wait;
}

const FAILED: Readonly<Record<InstallerActionId, string>> = { insert: 'Not inserted', run: 'Not run', copy: 'Not copied', background: 'Not started', cancel: 'Not cancelled', delete: 'Not deleted' };

/** Does the work and says why it could not. */
export function guarded(dialogs: Dialogs, title: string, work: () => Promise<unknown>): void {
  work().catch((error: unknown) => dialogs.notice(`${title}: ${messageOf(error)}`, 'error'));
}

/** The session's terminal, where what was typed shows. */
export function openTerminal(navigation: Navigation, { sessionId, projectId }: SessionRow): void {
  navigation.open('terminal.live', { sessionId, ...(projectId ? { projectId } : {}) });
}

type InstallId = 'insert' | 'run' | 'copy' | 'background';

/** Why the session cannot take this way, or null. */
function blockedBy(id: InstallId, { entry, data }: EntryJob, chosen: SessionRow): string | null {
  const action = installerActions(data.runs[entry.id], chosen).find((one) => one.id === id);
  if (!action) return 'A plain terminal takes no prompt.';
  return action.disabled ?? null;
}

async function inBackground({ link, dialogs }: Tools, { entry, data }: EntryJob, chosen: SessionRow): Promise<void> {
  if (await dialogs.confirm({ ...backgroundQuestion(entry, data, chosen.cli), danger: true, allows: true })) await runInBackground(link, entry.id, chosen);
}

/** Opened from the session's Chat, Insert writes the prompt in its message box. False when it was not. */
async function intoChat({ link, chatOf }: Tools, { entry }: EntryJob, chosen: SessionRow): Promise<boolean> {
  const put = chatOf?.(chosen.sessionId);
  if (!put) return false;
  const prompt = await installPrompt(link, entry.id, chosen.cli);
  put((draft) => appendToLine(draft, prompt));
  return true;
}

/** Insert and Run type in the session, whose terminal then shows; nothing moves when the session holds what was typed. */
async function inTerminal({ link, dialogs, navigation }: Tools, id: 'insert' | 'run', { entry, wait }: EntryJob, chosen: SessionRow): Promise<void> {
  const typist = { link, dialogs };
  if (id === 'run' && !(await dialogs.confirm({ ...runHereQuestion(entry, chosen.cli), danger: true, allows: true }))) return;
  const typed = id === 'insert' ? await insertPrompt(typist, entry.id, chosen) : await runPrompt(typist, entry.id, chosen, wait);
  if (typed) openTerminal(navigation, chosen);
}

/** Insert, Run, Copy prompt and Run in background: they need a session that can take them. */
async function install(tools: Tools, id: InstallId, job: EntryJob): Promise<void> {
  const chosen = await job.session();
  if (!chosen) return;
  const why = blockedBy(id, job, chosen);
  if (why !== null) tools.dialogs.notice(why, 'error');
  else if (id === 'background') await inBackground(tools, job, chosen);
  else if (id === 'copy') tools.copy(await installPrompt(tools.link, job.entry.id, chosen.cli));
  else if (id === 'run' || !(await intoChat(tools, job, chosen))) await inTerminal(tools, id, job, chosen);
}

export function perform(tools: Tools, id: InstallerActionId, job: EntryJob): void {
  const { link, dialogs } = tools;
  guarded(dialogs, FAILED[id], async () => {
    if (id === 'cancel') await cancelInstall(link, job.entry.id);
    else if (id !== 'delete') await install(tools, id, job);
    else if (await dialogs.confirm(deleteQuestion(job.entry))) await deleteInstaller(link, job.entry.id);
  });
}

/** Every way to install the entry, in the chosen session. */
export function openMenu(tools: Tools, job: EntryJob): void {
  guarded(tools.dialogs, 'Not done', async () => {
    const chosen = await job.session();
    if (!chosen) return;
    const actions = installerActions(job.data.runs[job.entry.id], chosen);
    const choices = actions.map(({ id, label, disabled }) => (disabled ? { id, title: label, detail: disabled, disabled: true } : { id, title: label }));
    const picked = await tools.dialogs.pick({ title: job.entry.name, choices });
    const action = actions.find((one) => one.id === picked);
    if (action) perform(tools, action.id, { ...job, session: () => Promise.resolve(chosen) });
  });
}

const FILES = {
  [EXPORT_ID]: { failed: 'Not exported', write: exportInstallers, asked: { title: 'Export installers', label: 'Path of the file to write', verb: 'export' as const, initial: '~/installers.json' } },
  [IMPORT_ID]: { failed: 'Not imported', write: importInstallers, asked: { title: 'Import installers', label: 'Path of the file to read', verb: 'import' as const } },
};

/** The desktop app's dialog asks before it replaces a file: here the path is written, so the question is this one. */
const mayWrite = async (dialogs: Dialogs, file: string): Promise<boolean> => !existsSync(file) || (await dialogs.confirm({ title: 'Replace the file?', text: `${file} is there already: what is in it is lost.`, yes: 'Replace', danger: true }));

/** Asks for the file's path, then exports or imports, and says what came of it. */
function listFile({ link, dialogs }: Tools, way: keyof typeof FILES): void {
  const { failed, write, asked } = FILES[way];
  guarded(dialogs, failed, async () => {
    const written = await dialogs.prompt(asked);
    if (!written?.trim()) return;
    const file = filePathOf(written);
    if (way === EXPORT_ID && !(await mayWrite(dialogs, file))) return;
    const said = await write(link, file);
    if (said) dialogs.notice(said);
  });
}

/** One setting at a time: which, then its value; or a file of the list, or the app's entries restored. */
export function openSettings(tools: Tools, data: DeviceInstallers): void {
  const { link, dialogs } = tools;
  guarded(dialogs, 'Not saved', async () => {
    const id = await dialogs.pick({ title: 'Installer settings', choices: settingRows(data) });
    if (id === null) return;
    if (id === PROMPT_ID) {
      await editPrompt(tools, data);
      return;
    }
    if (id === EXPORT_ID || id === IMPORT_ID) {
      listFile(tools, id);
      return;
    }
    if (id === RESTORE_ID) {
      if (await dialogs.confirm(RESTORE_QUESTION)) await restoreInstallers(link);
      return;
    }
    const asked = settingPick(data, id);
    const choice = asked ? await dialogs.pick(asked) : null;
    if (choice !== null) await saveInstallerSettings(link, settingChange(id, choice));
  });
}
