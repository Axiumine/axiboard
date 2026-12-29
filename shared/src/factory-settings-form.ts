// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { COMMIT_STYLE_OPTIONS, NO_REMOTE_TEXT, automaticText, baseHint, blankNote, builtInOf, builtInTitle, checkHint, foundBase, foundCheck, preflightKind, preflightLevelText, protectedHint } from './factory-field-text';
import { LEVEL_LABELS } from './factory-labels';
import { adjustedFields, adjustedNote } from './factory-settings-adjusted';
import { blankFields, draftOf, folderBlock, rebase, settingsPatch, type Draft, type FolderDraft, type Form } from './factory-settings-draft';
import type { FactoryPreflight, FactorySettings, FolderView } from './factory-types';
import type { FactorySettingsPatchDto } from './remote/dto-factory';

// The form of the Settings view of the Factory tab (the desktop's SettingsPanel and FolderSection): the draft the user edits, the
// patch it makes, and what a save says. The draft, the patch and the notes are @axiboard/shared/factory-settings-draft and
// factory-settings-adjusted, one copy; the screens keep the draft in their own state and only draw what is said here.

/** A choice of a list: its value, its words and whether it can be taken. */
type Choice = { key: string; label: string; disabled?: boolean };

/** The form for the settings now: the one the user was editing, following the stored settings for what they did not touch. */
function currentForm(held: Form | null, settings: FactorySettings, folders: readonly string[], views: readonly FolderView[]): Form {
  const fresh = draftOf(settings, folders, views);
  return held === null ? { saved: fresh, draft: fresh } : rebase(held, fresh);
}

/** The form after the user changed some fields. */
const editDraft = (form: Form, patch: Partial<Draft>): Form => ({ saved: form.saved, draft: { ...form.draft, ...patch } });

/** The block of a folder in the form. */
const folderOf = (form: Form, settings: FactorySettings, folder: string, view: FolderView | undefined): FolderDraft => folderBlock(form.draft, settings, folder, view);

/** The form after the user changed some fields of a folder. */
function folderEdited(form: Form, settings: FactorySettings, { folder, view, patch }: { folder: string; view: FolderView | undefined; patch: Partial<FolderDraft> }): Form {
  return editDraft(form, { folders: { ...form.draft.folders, [folder]: { ...folderOf(form, settings, folder, view), ...patch } } });
}

/** What Save sends: the fields the user changed since the form was made or last saved. */
const savePatch = (form: Form, settings: FactorySettings): FactorySettingsPatchDto => settingsPatch(form.saved, form.draft, settings);

/** The form made again from the settings the computer kept: what was saved is what is shown. */
function savedForm(kept: FactorySettings, folders: readonly string[], views: readonly FolderView[]): Form {
  const next = draftOf(kept, folders, views);
  return { saved: next, draft: next };
}

/** What a save did besides saving: the blank fields it left as they were and the numbers it fitted to the limits. */
type SaveResult = { left: string[]; adjusted: string[] };

function saveResultOf(patch: FactorySettingsPatchDto, draft: Draft, kept: FactorySettings, before: FactorySettings): SaveResult {
  return { left: blankFields(draft), adjusted: adjustedFields(patch, kept, before) };
}

/** The lines under Save once a save worked: that it did, what it fitted to the limits and what it left as it was. */
function saveNotes(result: SaveResult): string[] {
  return ['Saved', ...(result.adjusted.length > 0 ? [adjustedNote(result.adjusted)] : []), ...(result.left.length > 0 ? [blankNote(result.left)] : [])];
}

/** The default folder's list: the automatic choice, naming the folder the factory would pick, and every folder of the project. */
function defaultFolderChoices(folders: readonly string[], automatic: string | null): Choice[] {
  return [{ key: '', label: automaticText(automatic) }, ...folders.map((folder) => ({ key: folder, label: folder }))];
}

type FolderFieldsView = {
  checkHint: string;
  checkPlaceholder: string;
  baseHint: string;
  basePlaceholder: string;
  protectedHint: string;
  /** The built-in protected paths, listed apart, or null when the engine says none. */
  builtIn: { title: string; paths: readonly string[] } | null;
  commitStyles: Choice[];
};

/** What a folder's fields say about themselves: the hints and placeholders that tell what an empty field means for this folder. */
function folderFields(draft: FolderDraft, view: FolderView | undefined): FolderFieldsView {
  const builtIn = builtInOf(view);
  return {
    checkHint: checkHint(draft, view),
    checkPlaceholder: foundCheck(draft, view),
    baseHint: baseHint(draft, view),
    basePlaceholder: foundBase(draft, view),
    protectedHint: protectedHint(builtIn),
    builtIn: builtIn.length > 0 ? { title: builtInTitle(builtIn.length), paths: builtIn } : null,
    commitStyles: COMMIT_STYLE_OPTIONS.map(({ value, label }) => ({ key: value, label })),
  };
}

const MARKS = { ok: '✓', note: 'i', failed: '✗' } as const;

type PreflightView = {
  items: { key: string; kind: 'ok' | 'note' | 'failed'; mark: string; text: string }[];
  note: string | null;
  level: string;
};

/** What the check of a folder found: each finding marked, and how far jobs may go. */
function preflightView(result: FactoryPreflight): PreflightView {
  return {
    items: result.items.map((item) => {
      const kind = preflightKind(item);
      return { key: item.key, kind, mark: MARKS[kind], text: item.text };
    }),
    note: result.local ? NO_REMOTE_TEXT : null,
    level: preflightLevelText(result.maxLevel, (level) => LEVEL_LABELS[level]),
  };
}

export type { SaveResult, FolderFieldsView, PreflightView, Choice };
export { currentForm, editDraft, folderOf, folderEdited, savePatch, savedForm, saveResultOf, saveNotes, defaultFolderChoices, folderFields, preflightView };
