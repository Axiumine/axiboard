// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's global settings as a screen outside the desktop's Settings shows them, the phone's and the
// terminal's (Axiboard Server): which fields each tab has (the shared catalog, in the desktop panel's order), how an
// edited control becomes the patch the computer saves, and what a folder's own settings show. The computer checks
// the patch again; checking it here too lets a refused value say why without a round trip. No DOM, no Node.
import { ACCENT_DEFAULT, EDITOR_PREFS, FIELDS, changedPatch, validateGlobalPatch } from './settings-model';
import type { FieldKind, SettingField } from './settings-model';
import type { GlobalSettingsInfo, HarnessOption, TerminalEngineStatus } from './remote/dto-review';
import { textOf } from './text-of';

type CatalogTabKey = 'application' | 'notifications' | 'features' | 'agents' | 'voice' | 'editor';

/**
 * One control of a tab: a field of the catalog, or one of the Editor's
 * preferences, whose key is then 'editorPrefs.<name>' (as changedPatch takes it).
 */
type SettingsField = SettingField & { kind: Exclude<FieldKind, 'editorPrefs'> };

/** What a control gives: a switch's state, a field's text, a choice's key, a colour, or the switched-off CLIs. */
type FieldInput = string | boolean | readonly string[];

type FieldResult = { ok: true; patch: Record<string, unknown> | null } | { ok: false; error: string };

/** The end of a control's save: `stored` is the computer's answer (the settings as it stored them) when it saved. */
type CommitResult = { saved: boolean; error: string | null; stored?: Record<string, unknown> };

/** The note under a control: "Saved" for a moment, or why its value was not saved. */
type SaveNote = { saved: true } | { error: string };

/** A choice as a control lists it: `key` is its value as text (null is ''). */
interface ChoiceItem {
  key: string;
  label: string;
  value: string | null;
}

/** The desktop's words beside the last CLI still on, which cannot be switched off. */
const KEPT_ON = 'Kept on — at least one CLI must stay enabled';

const PREF_PREFIX = 'editorPrefs.';

/**
 * Application's Project Templates row (the computer's templates folder, read
 * only) is not a setting: it comes right after this field, as on the desktop.
 */
const TEMPLATES_AFTER = 'projectsRoot';

/** Every field but the Editor's preferences as one is a control of its own. */
const isControl = (field: SettingField): field is SettingsField => field.kind !== 'editorPrefs';
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;
const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

/** The sections of a tab, in order, with their controls. */
function fieldsFor(tab: CatalogTabKey): { section: string; fields: SettingsField[] }[] {
  const sections: { section: string; fields: SettingsField[] }[] = [];
  for (const field of FIELDS) {
    if (field.tab !== tab) continue;
    let group = sections.find((s) => s.section === field.section);
    if (!group) {
      group = { section: field.section, fields: [] };
      sections.push(group);
    }
    group.fields.push(...controlsOf(field));
  }
  return sections;
}

// The Editor's preferences are one setting saved one name at a time: a switch each.
function controlsOf(field: SettingField): SettingsField[] {
  if (isControl(field)) return [field];
  const { tab, section, folder } = field;
  return EDITOR_PREFS.filter((p) => p.name !== 'languageServers').map((p) => ({ tab, section, folder, key: `${PREF_PREFIX}${p.name}`, kind: 'bool' as const, label: p.label, help: p.help, default: p.fallback }));
}

/** Whether the computer has this setting: one from before it does not give its value, and would refuse a change. */
const computerHas = (field: SettingsField, info: GlobalSettingsInfo): boolean => savedValue(field, info) !== undefined;

/** The value in force of a control's setting, as the computer gave it. */
function savedValue(field: SettingsField, info: GlobalSettingsInfo): unknown {
  const values: Readonly<Record<string, unknown>> = { ...info.values };
  if (!field.key.startsWith(PREF_PREFIX)) return values[field.key];
  const prefs: Readonly<Record<string, unknown>> = { ...info.values.editorPrefs };
  return prefs[field.key.slice(PREF_PREFIX.length)];
}

/** What only the computer may change (it refuses a phone's patch): shown here as it is. */
const isReadOnly = (field: SettingsField): boolean => field.where === 'computer';

/** What an empty text of theirs means. */
const EMPTY_TEXT: Readonly<Record<string, string>> = { voiceShortcut: 'Not set', voiceMicrophone: 'The system’s' };

/** The value of a setting that is only shown. */
function readOnlyText(field: SettingsField, info: GlobalSettingsInfo): string {
  if (field.kind === 'bool') return savedValue(field, info) ? 'On' : 'Off';
  const text = fieldText(field, info);
  if (!text) return EMPTY_TEXT[field.key] ?? 'Not set';
  // The keys are saved by their place on the keyboard: Ctrl+Alt+KeyV.
  return field.key === 'voiceShortcut' ? text.replace(/(^|\+)(?:Key|Digit)(?=.$)/, '$1') : text;
}

/** A choice's key for a value (null is ''). */
const choiceKey = (value: unknown): string => (value === null || value === undefined ? '' : textOf(value));

/** The choices of a field: the catalog's, the shells of the computer for Shell Profile. */
function choicesFor(field: SettingsField, info: GlobalSettingsInfo): ChoiceItem[] {
  const choices = [...(field.choices || [])];
  if (field.key === 'shellProfile') choices.push(...info.options.shellProfiles.map((p) => ({ value: p.id, label: p.name })));
  // The desktop's select names "no mode" this way.
  return choices.map((c) => ({ key: choiceKey(c.value), label: c.value === null ? 'Default (none)' : c.label, value: c.value }));
}

// Empty or not a whole number is refused, with the range.
function wholeNumber(raw: FieldInput): number {
  const text = typeof raw === 'string' ? raw.trim() : '';
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

// The default accent is saved as none, as the desktop does.
const noDefaultAccent = (value: unknown): unknown => (value === ACCENT_DEFAULT ? null : value);

/** What a control gives, as the value of its setting. */
function typedValue(field: SettingsField, raw: FieldInput, info: GlobalSettingsInfo): unknown {
  switch (field.kind) {
    case 'int':
      return wholeNumber(raw);
    case 'choice': {
      const choice = choicesFor(field, info).find((c) => c.key === raw);
      return choice ? choice.value : raw;
    }
    case 'color':
      return noDefaultAccent(typeof raw === 'string' ? raw.trim().toLowerCase() : raw);
    case 'harnesses':
      // The only object a control gives is the list of the CLIs.
      return typeof raw === 'object' ? [...raw] : raw;
    default:
      return raw;
  }
}

/**
 * The patch an edited control saves: `patch: null` when the value (trimmed)
 * is the one in force, so nothing is written; `ok: false` with the reason when
 * the value cannot be saved.
 */
function parseFieldInput(field: SettingsField, raw: FieldInput, info: GlobalSettingsInfo): FieldResult {
  const inForce = savedValue(field, info);
  const patch = changedPatch(field.key, typedValue(field, raw, info), field.kind === 'color' ? noDefaultAccent(inForce) : inForce);
  if (!patch) return { ok: true, patch: null };
  const checked = validateGlobalPatch(patch, {
    harnessIds: info.options.harnesses.map((h) => h.id),
    shellProfileIds: info.options.shellProfiles.map((p) => p.id),
  });
  return checked.ok ? { ok: true, patch: checked.patch } : { ok: false, error: checked.error };
}

/** The CLIs switched off once `id` is switched on or off, the others as `off` has them. */
function harnessesOff(harnesses: readonly HarnessOption[], off: readonly string[], id: string, on: boolean): string[] {
  return harnesses.filter((h) => (h.id === id ? !on : off.includes(h.id))).map((h) => h.id);
}

/** The one CLI still on, which stays on; null while two or more are. */
function lastHarnessOn(harnesses: readonly HarnessOption[], off: readonly string[]): string | null {
  const [only = null, more = null] = harnesses.filter((h) => !off.includes(h.id)).map((h) => h.id);
  return more === null ? only : null;
}

/** The desktop's line under Terminal Engine: which engine runs the sessions now. */
function terminalEngineNow(status: TerminalEngineStatus | null | undefined): string {
  if (status?.engine !== 'hc') return `Now: inside Axiboard. ${status?.reason || ''}`.trimEnd();
  const where = status.source === 'bundled' ? 'the copy inside the app' : status.path;
  return `Now: herdr-core ${status.version} (${where}), session "${status.session}".`;
}

/**
 * Save an edited control: nothing is sent when the value is refused or is the
 * one in force. `error` is why it was not saved (here or by the computer); the
 * control then shows the saved value again.
 */
async function commitField(field: SettingsField, raw: FieldInput, info: GlobalSettingsInfo | undefined, save: (patch: Record<string, unknown>) => Promise<unknown>): Promise<CommitResult> {
  if (!info) return { saved: false, error: "The computer's settings are not loaded yet." };
  const res = parseFieldInput(field, raw, info);
  if (!res.ok) return { saved: false, error: res.error };
  if (!res.patch) return { saved: false, error: null };
  try {
    const answer = await save(res.patch);
    const stored = isRecord(answer) && isRecord(answer.settings) ? answer.settings : undefined;
    return stored ? { saved: true, error: null, stored } : { saved: true, error: null };
  } catch (err) {
    return { saved: false, error: (err instanceof Error && err.message) || 'Not saved' };
  }
}

/**
 * The note under a control once its save is done: why it was not saved,
 * "Kept on" when the computer kept on a CLI this save switched off (from its
 * answer, as the desktop does, not from settings read before), else "Saved";
 * null when nothing was sent.
 */
function noteAfterSave(field: SettingsField, raw: FieldInput, result: CommitResult): SaveNote | null {
  if (result.error) return { error: result.error };
  if (!result.saved) return null;
  const off = result.stored?.disabledHarnesses;
  const keptOn = field.kind === 'harnesses' && typeof raw === 'object' && isList(off) && off.length < raw.length;
  return keptOn ? { error: KEPT_ON } : { saved: true };
}

/** The text a text, path or number field shows for the value in force ('' for none). */
function fieldText(field: SettingsField, info: GlobalSettingsInfo): string {
  const saved = savedValue(field, info);
  return saved === null || saved === undefined ? '' : textOf(saved);
}

/**
 * What a text, path or number field shows once its save is done: nothing new
 * (null) while it is being typed in again, else the value in force as last
 * read (`now`, read again after a save), never what was typed: the computer
 * may have saved it otherwise (007 is 7, a trimmed text), or another device
 * the same setting. `fallback` when the settings are gone.
 */
function textAfterSave(field: SettingsField, now: GlobalSettingsInfo | undefined, fallback: string, editing: boolean): string | null {
  if (editing) return null;
  return now ? fieldText(field, now) : fallback;
}

/** Under a CLI's switch, as the desktop says it. */
const harnessHelp = (id: string): string => `Scan for ${id} sessions, show them, and offer it when starting one`;

const TEMPLATES = {
  label: 'Project Templates',
  help: 'One folder per template, each with a template.json and the files a new project starts with. Add a folder to add a template.',
  none: 'No templates folder on the computer.',
} as const;

/** The sections a folder's own settings have: the CLIs & sessions fields a folder may override. */
function folderFields(): { section: string; fields: SettingsField[] }[] {
  return fieldsFor('agents')
    .map(({ section, fields }) => ({ section, fields: fields.filter((f) => f.folder) }))
    .filter((s) => s.fields.length > 0);
}

/** A field of a folder: whether it follows the global setting, the value in force there, and what it saves once it stops following. */
function folderField(field: SettingsField, own: unknown, info: GlobalSettingsInfo): { inherits: boolean; value: unknown; override: unknown } {
  const inherits = own === undefined || own === null;
  const inherited = savedValue(field, info) ?? field.default;
  // A choice of no value ("Default (none)") is what "Use global default" stores.
  const override = inherited ?? choicesFor(field, info).find((c) => c.value !== null)?.value ?? field.default;
  return { inherits, value: inherits ? inherited : own, override };
}

export type { CatalogTabKey, SettingsField, FieldInput, FieldResult, CommitResult, SaveNote, ChoiceItem };
export { KEPT_ON, TEMPLATES, TEMPLATES_AFTER, fieldsFor, computerHas, savedValue, isReadOnly, readOnlyText, choiceKey, choicesFor, parseFieldInput, harnessesOff, lastHarnessOn, terminalEngineNow, commitField, noteAfterSave, fieldText, textAfterSave, harnessHelp, folderFields, folderField };
