// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory's settings as the fields of a form, and what changing one does to the draft that is saved.
import { budgetSection, hoursSection, limitSections, ruleSections, ruleSwitches, switchRows, type NumberBoxView } from '@axiboard/shared/factory-settings-boxes';
import { FIELD_TEXT, SWITCH_TEXT } from '@axiboard/shared/factory-field-text';
import { defaultFolderChoices, editDraft, folderEdited, folderFields, folderOf } from '@axiboard/shared/factory-settings-form';
import type { Draft, FolderDraft, Form } from '@axiboard/shared/factory-settings-draft';
import { chooseStageProvider, setCodexModel, setOpenRouterModel, setStageAlias, stageRows, type StageRow } from '@axiboard/shared/factory-stage-rows';
import type { FullState } from '@axiboard/shared/factory-run-view';
import { PROVIDER_ORDER, type ModelStage } from '@axiboard/shared/factory-labels';
import { CLAUDE_MODELS } from '@axiboard/shared/factory-provider-choice';
import { PROVIDER_STAGES } from '@axiboard/shared/factory-settings';
import type { FolderView, ProviderStage } from '@axiboard/shared/factory-types';
import type { Field } from '../../ui/form';

const text = (id: string, label: string, value: string, more: { help?: string | undefined; placeholder?: string | undefined; multiline?: boolean } = {}): Field => ({ kind: 'text', id, label, value, ...more });
const flag = (id: string, label: string, value: boolean, help?: string): Field => ({ kind: 'switch', id, label, value, help });
interface Chosen {
  readonly value: string;
  readonly choices: readonly { key: string; label: string; disabled?: boolean | undefined }[];
  readonly help?: string | undefined;
}
const pick = (id: string, label: string, { value, choices, help }: Chosen): Field => ({
  kind: 'choice',
  id,
  label,
  value,
  help,
  choices: choices.map(({ key, label: title, disabled }) => ({ id: key, title, ...(disabled ? { disabled } : {}) })),
});

const box = (one: NumberBoxView<string>, help?: string): Field => text(one.key, one.label, one.value, { help: help ?? one.title, placeholder: one.placeholder });

function whereFields(draft: Draft, state: FullState): Field[] {
  const folders = (state.folders ?? []).map((view) => view.path);
  const automatic = state.settings.defaultFolder === undefined ? (state.defaultFolder ?? null) : null;
  return [
    pick('defaultFolder', FIELD_TEXT.defaultFolder.label, { value: draft.defaultFolder, choices: defaultFolderChoices(folders, automatic), help: FIELD_TEXT.defaultFolder.hint }),
    text('issueLabel', FIELD_TEXT.issueLabel.label, draft.issueLabel, { help: FIELD_TEXT.issueLabel.hint }),
    text('trustedBots', FIELD_TEXT.trustedBots.label, draft.trustedBots, { help: FIELD_TEXT.trustedBots.hint }),
  ];
}

/** The fields of one folder: `folder:<its place>:<the field>`. */
function fieldsOfFolder(form: Form, state: FullState, { view, at }: { view: FolderView; at: number }): Field[] {
  const draft = folderOf(form, state.settings, view.path, view);
  const shown = folderFields(draft, view);
  const id = (key: keyof FolderDraft): string => `folder:${at}:${key}`;
  const of = (label: string): string => `${view.path} — ${label}`;
  const review = view.reviewSwitches ? [flag(id('leaveLockFilesOut'), of(SWITCH_TEXT.leaveLockFilesOut), draft.leaveLockFilesOut !== false), flag(id('askOnTestRemoval'), of(SWITCH_TEXT.askOnTestRemoval), draft.askOnTestRemoval !== false)] : [];
  return [
    text(id('checkCommand'), of(FIELD_TEXT.checkCommand.label), draft.checkCommand, { help: shown.checkHint, placeholder: shown.checkPlaceholder }),
    text(id('setupCommand'), of(FIELD_TEXT.setupCommand.label), draft.setupCommand, { help: FIELD_TEXT.setupCommand.hint }),
    ...(view.screenshots ? [text(id('screenshotCommand'), of(FIELD_TEXT.screenshotCommand.label), draft.screenshotCommand ?? '', { help: FIELD_TEXT.screenshotCommand.hint })] : []),
    text(id('baseBranch'), of(FIELD_TEXT.baseBranch.label), draft.baseBranch, { help: shown.baseHint, placeholder: shown.basePlaceholder }),
    pick(id('commitStyle'), of(FIELD_TEXT.commitStyle.label), { value: draft.commitStyle, choices: shown.commitStyles }),
    text(id('protectedPaths'), of(FIELD_TEXT.protectedPaths.label), draft.protectedPaths, { help: shown.builtIn ? `${shown.protectedHint} ${shown.builtIn.title}: ${shown.builtIn.paths.join(', ')}` : shown.protectedHint, multiline: true }),
    flag(id('worktreeGraph'), of(SWITCH_TEXT.worktreeGraph), draft.worktreeGraph, FIELD_TEXT.worktreeGraph.hint),
    ...review,
  ];
}

function limitFields(draft: Draft, state: FullState): Field[] {
  const limits = limitSections(draft).flatMap((section) => section.boxes.map((one) => box(one, section.warning ?? section.hint)));
  const rules = state.settings.rules === undefined ? [] : [...ruleSections(draft).map((rule) => text(`rule:${rule.key}`, rule.label, rule.box.value, { help: rule.hint })), ...ruleSwitches(draft).map((rule) => flag(`rule:${rule.key}`, rule.label, rule.value, rule.hint))];
  const hours = hoursSection(draft);
  const budgets = budgetSection(draft);
  return [...limits, ...rules, flag('anyHours', `${hours.label}: ${hours.switchLabel}`, hours.any, hours.hint), ...hours.boxes.map((one) => box(one)), ...switchRows(draft).map((row) => flag(row.key, row.label, row.value, row.hint)), ...budgets.boxes.map((one) => box(one, budgets.hint))];
}

/** Who runs a stage and on which model; the field of the model is named after who runs it. */
function stageFields({ stage, help, provider, choices, control, note }: StageRow): Field[] {
  const who = pick(`provider:${stage}`, `Stage ${stage}: provider`, { value: provider, choices, help: note ?? help });
  const label = `Stage ${stage}: model`;
  if (control.kind === 'claude') return [who, pick(`claude:${stage}`, label, { value: control.value, choices: control.options })];
  if (control.kind === 'codex') return [who, text(`codex:${stage}`, label, control.value, { placeholder: control.placeholder, help: control.suggestions.join(', ') })];
  if (control.kind === 'opencode') return [who, text(`opencode:${stage}`, label, control.current ?? control.value ?? '', { help: 'ctrl+o lists the models of OpenRouter.' })];
  return [{ ...who, help: control.text }];
}

export function settingsFields(form: Form, state: FullState): Field[] {
  const views = state.folders ?? [];
  return [...whereFields(form.draft, state), ...views.flatMap((view, at) => fieldsOfFolder(form, state, { view, at })), ...limitFields(form.draft, state), ...stageRows(form.draft, state.settings, state.providers).flatMap(stageFields)];
}

const MODEL_STAGES: readonly ModelStage[] = ['intake', 'spec', 'build', 'approve'];

/** The draft with one field of a stage changed, or null when the id is not one of a stage. */
function stageValue(form: Form, { kind, stage, value }: { kind: string; stage: ProviderStage; value: string }): Form | null {
  const { draft } = form;
  const provider = PROVIDER_ORDER.find((one) => one === value);
  const alias = CLAUDE_MODELS.find((one) => one === value);
  const judged = MODEL_STAGES.find((one) => one === stage);
  if (kind === 'provider' && provider) return editDraft(form, chooseStageProvider(draft, stage, provider));
  if (kind === 'claude' && alias && judged) return editDraft(form, setStageAlias(draft, judged, alias));
  if (kind === 'codex') return editDraft(form, setCodexModel(draft, stage, value));
  return kind === 'opencode' ? editDraft(form, setOpenRouterModel(draft, stage, value)) : null;
}

/** The draft with the field `id` changed to `value`. */
export function withValue(form: Form, state: FullState, { id, value }: { id: string; value: string | boolean }): Form {
  const [kind = '', name = '', key = ''] = id.split(':');
  if (kind === 'folder') {
    const view = (state.folders ?? [])[Number(name)];
    return view ? folderEdited(form, state.settings, { folder: view.path, view, patch: { [key]: value } }) : form;
  }
  if (kind === 'rule') return editDraft(form, { rules: { ...form.draft.rules, [name]: value } });
  const stage = PROVIDER_STAGES.find((one) => one === name);
  return (stage ? stageValue(form, { kind, stage, value: String(value) }) : null) ?? editDraft(form, { [id]: value });
}
