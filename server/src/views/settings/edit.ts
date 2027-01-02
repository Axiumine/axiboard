// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Enter does on a setting: a switch turns, a choice is picked, a text is asked; then it is saved.
import type { CliChoices } from '@axiboard/shared/cli-choices';
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { KEPT_ON, choiceKey, choicesFor, fieldText, fieldsFor, harnessesOff, noteAfterSave, savedValue, type FieldInput, type SaveNote, type SettingsField } from '@axiboard/shared/settings-fields';
import { ACCENT_PRESETS } from '@axiboard/shared/settings-model';
import { effortLeftBehind, workNames, type WorkName } from '@axiboard/shared/settings-work-names';
import { textOf } from '@axiboard/shared/text-of';
import type { Dialogs } from '../../ui/contract';
import type { SettingRow } from './rows';
import type { Save } from './store';

export interface EditContext {
  readonly dialogs: Dialogs;
  readonly info: GlobalSettingsInfo;
  readonly clis: readonly CliChoices[];
  readonly save: Save;
}

/** The choice that asks for a name no list has: no model starts with a space. */
export const OTHER_NAME = ' other';

function askHarness({ harness, locked, value }: SettingRow, { dialogs, info }: EditContext): FieldInput | null {
  if (!harness) return null;
  if (locked) {
    dialogs.notice(KEPT_ON);
    return null;
  }
  return harnessesOff(info.options.harnesses, info.values.disabledHarnesses, harness, value === 'Off');
}

function askChoice(field: SettingsField, { dialogs, info }: EditContext): Promise<string | null> {
  const choices = choicesFor(field, info).map(({ key, label }) => ({ id: key, title: label }));
  return dialogs.pick({ title: field.label, choices, initial: choiceKey(savedValue(field, info)) });
}

/** The choice that asks for any colour: no colour is written so. */
const ANY_COLOR = 'any';

/** The accent's presets, the colour chosen elsewhere outside them, and any other, written. */
async function askColor(field: SettingsField, { dialogs, info }: EditContext): Promise<string | null> {
  const current = textOf(savedValue(field, info));
  const choices = ACCENT_PRESETS.map(({ color, label }) => ({ id: color, title: label, detail: color }));
  if (!choices.some(({ id }) => id === current)) choices.push({ id: current, title: `Custom ${current}`, detail: current });
  const picked = await dialogs.pick({ title: field.label, choices: [...choices, { id: ANY_COLOR, title: 'Write another color…', detail: '#rrggbb' }], initial: current });
  return picked === ANY_COLOR ? await dialogs.prompt({ title: field.label, label: 'A color as #rrggbb', verb: 'save', initial: current }) : picked;
}

function writeText(field: SettingsField, { dialogs, info }: EditContext): Promise<string | null> {
  return dialogs.prompt({ title: field.label, label: field.help, verb: 'save', initial: fieldText(field, info), multiline: field.multiline ?? false });
}

async function pickName(field: SettingsField, names: readonly WorkName[], context: EditContext): Promise<string | null> {
  const choices = [...names.map(({ key, label }) => ({ id: key, title: label })), { id: OTHER_NAME, title: 'Write another name…' }];
  const picked = await context.dialogs.pick({ title: field.label, choices, initial: fieldText(field, context.info) });
  return picked === OTHER_NAME ? writeText(field, context) : picked;
}

/** The new value of a row, or null when nothing is to be saved. */
async function ask(row: SettingRow, field: SettingsField, context: EditContext): Promise<FieldInput | null> {
  switch (field.kind) {
    case 'harnesses':
      return askHarness(row, context);
    case 'bool':
      return !savedValue(field, context.info);
    case 'choice':
      return askChoice(field, context);
    case 'color':
      return askColor(field, context);
    default: {
      const names = workNames(field, context.info, context.clis);
      return names.length ? pickName(field, names, context) : writeText(field, context);
    }
  }
}

/** A model that does not take the saved effort puts it back to the default. */
async function dropEffort(field: SettingsField, model: string, { info, clis, save }: EditContext): Promise<void> {
  const effort = effortLeftBehind(field, model, info, clis);
  const left = fieldsFor('agents')
    .flatMap(({ fields }) => fields)
    .find(({ key }) => key === effort);
  if (left) await save(left, '');
}

/** What the desktop says once one of these is changed: the running sessions keep what they have. */
const CHANGED: Readonly<Record<string, string>> = {
  mcpEmulation: 'IDE Emulation setting changed. New sessions will use the updated setting — running sessions are not affected.',
  ideBasePort: 'IDE port changed. New sessions start from it — running sessions keep their port.',
};

async function afterSave(field: SettingsField, raw: FieldInput, context: EditContext): Promise<void> {
  await dropEffort(field, textOf(raw), context);
  const said = CHANGED[field.key];
  if (said) context.dialogs.notice(said);
}

/** Changes a setting. The note to show under it, or null when nothing was sent. */
export async function editRow(row: SettingRow, context: EditContext): Promise<SaveNote | null> {
  const { field } = row;
  if (!field) return null;
  const raw = await ask(row, field, context);
  if (raw === null) return null;
  const result = await context.save(field, raw);
  if (result.saved) await afterSave(field, raw, context);
  return noteAfterSave(field, raw, result);
}
