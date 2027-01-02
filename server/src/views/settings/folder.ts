// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One folder's own settings (the desktop's Folder Settings): the CLIs settings a folder may override, each
// following the global one until it has its own. A change is saved as it is made.
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { choiceKey, choicesFor, folderField, folderFields, type SaveNote, type SettingsField } from '@axiboard/shared/settings-fields';
import type { Dialogs } from '../../ui/contract';
import type { Link } from '../../link/link';
import { valueText } from './rows';
import { noted } from './store';

export const folderKey = (path: string): string => `project:${path}`;

/** The permissions, whose global value is the last one chosen at a start: the desktop's word for following it. */
const LAST_CHOICE: ReadonlySet<string> = new Set(['permissionMode', 'codexSandbox', 'codexApproval']);

interface Following {
  /** The box that follows it. */
  readonly box: string;
  /** What a row that follows it says after its value. */
  readonly after: string;
  /** Why such a row is not edited. */
  readonly why: string;
}

const followingOf = (box: string, what: string, after: string): Following => ({ box, after, why: `Follows ${what}: turn off “${box}” to change it.` });

const DEFAULTS = followingOf('Use global default', 'the global setting', 'global default');
const LASTS = followingOf('Use my last choice', 'your last choice', 'last choice');

/** How a field follows what holds outside the folder. */
export const following = (key: string): Following => (LAST_CHOICE.has(key) ? LASTS : DEFAULTS);

export interface FolderData {
  readonly own: Readonly<Record<string, unknown>>;
  readonly info: GlobalSettingsInfo;
}

export interface FolderRow {
  readonly id: string;
  readonly section: string;
  readonly title: string;
  readonly help: string;
  readonly value: string;
  /** “Use global default”, or “Use my last choice”, is on. */
  readonly inherits: boolean;
  readonly field: SettingsField;
}

export interface FolderContext {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly path: string;
  readonly data: FolderData;
}

export async function readFolder(link: Link, path: string): Promise<FolderData> {
  const [own, info] = await Promise.all([link.request('get-folder-settings', folderKey(path)), link.request('get-global-settings')]);
  return { own: own ?? {}, info };
}

export function folderRows({ own, info }: FolderData): FolderRow[] {
  return folderFields().flatMap(({ section, fields }) =>
    fields.map((field): FolderRow => {
      const { inherits, value } = folderField(field, own[field.key], info);
      return { id: field.key, section, title: field.label, help: field.help, value: valueText(field, value, info), inherits, field };
    }),
  );
}

/** Saves one field; `null` follows the global setting again. */
async function saveFolder({ link, path }: FolderContext, key: string, value: unknown): Promise<void> {
  const answer = await link.request('set-folder-settings', folderKey(path), { [key]: value });
  if (!answer.ok) throw new Error(answer.error || 'Not saved');
}

/** The new value of a field that has its own, or null when nothing is to be saved. */
async function ask(field: SettingsField, value: unknown, { dialogs, data }: FolderContext): Promise<unknown> {
  if (field.kind === 'bool') return !value;
  if (field.kind === 'choice') {
    // A choice of no value is what following the global one stores.
    const choices = choicesFor(field, data.info)
      .filter((choice) => choice.value !== null)
      .map(({ key, label }) => ({ id: key, title: label }));
    const picked = await dialogs.pick({ title: field.label, choices, initial: choiceKey(value) });
    return picked === choiceKey(value) ? null : picked;
  }
  const initial = [value].join('');
  const typed = await dialogs.prompt({ title: field.label, label: field.help, verb: 'save', initial });
  const text = typed?.trim();
  return text === undefined || text === initial ? null : text;
}

export async function editFolderRow({ field }: FolderRow, context: FolderContext): Promise<SaveNote | null> {
  const { inherits, value } = folderField(field, context.data.own[field.key], context.data.info);
  if (inherits) {
    context.dialogs.notice(following(field.key).why);
    return null;
  }
  const next = await ask(field, value, context);
  return next === null ? null : noted(() => saveFolder(context, field.key, next));
}

/** Turns “Use global default”, or “Use my last choice”, on or off. */
export function toggleInherit({ field }: FolderRow, context: FolderContext): Promise<SaveNote> {
  const { inherits, override } = folderField(field, context.data.own[field.key], context.data.info);
  return noted(() => saveFolder(context, field.key, inherits ? override : null));
}
