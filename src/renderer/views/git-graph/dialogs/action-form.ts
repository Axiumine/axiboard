// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A form of the shared modules (shared/src/git-graph-form.ts) as a dialog of the page: its fields as the gg-field
// markup, what is written in them read back, its errors shown in the dialog, which stays open to correct and try again.
// The phone app and the terminal draw the same forms in their own way.
import type { ActionForm, FormField, FormIo, FormValues } from '../../../../../shared/src/git-graph-form';
import { escapeHtml } from '../../../ui/utils';
import {
  type ActionResult,
  type DialogContext,
  type Outcome,
  checkedValues,
  control,
  gitGraphConfirmDestructive,
  gitGraphFieldCheckbox,
  gitGraphFieldRemoteList,
  gitGraphFieldSelect,
  gitGraphFieldText,
  gitGraphFieldTextarea,
  gitGraphOpenDialog,
  gitGraphRunDialogAction,
  gitGraphRunDialogActionMulti,
} from './dialog-core';

const elementId = (form: ActionForm, field: FormField): string => `gg-${form.id}-${field.id}`;

function fieldMarkup(form: ActionForm, field: FormField): string {
  const id = elementId(form, field);
  switch (field.kind) {
    case 'check':
      return gitGraphFieldCheckbox(id, field.label, field.value);
    case 'choice':
      return gitGraphFieldSelect(id, field.label, field.options, field.value);
    case 'remotes':
      return gitGraphFieldRemoteList(
        `gg-${form.id}`,
        field.names.map((name) => ({ name })),
        field.value,
      );
    case 'text':
      return field.lines ? gitGraphFieldTextarea(id, field.label, field.value, field.placeholder) : gitGraphFieldText(id, field.label, field.value, field.placeholder);
  }
}

/** A field that comes and goes is in a box of its own, which hides it. */
const boxed = (form: ActionForm, field: FormField): string => (field.shown ? `<div class="${elementId(form, field)}" hidden>${fieldMarkup(form, field)}</div>` : fieldMarkup(form, field));

const note = (kind: 'warning' | 'hint', text: string | undefined): string => (text === undefined ? '' : `<p class="gg-dialog-${kind}">${escapeHtml(text)}</p>`);

const bodyOf = (form: ActionForm): string => [note('warning', form.warning), note('hint', form.hint), ...form.fields.map((field) => boxed(form, field))].join('\n');

/** What is written in a field now. */
function valueOf(form: ActionForm, field: FormField, dialog: HTMLElement): FormValues[string] {
  const element = (): HTMLInputElement => control(dialog, `#${elementId(form, field)}`);
  const read: Record<FormField['kind'], () => FormValues[string]> = {
    remotes: () => checkedValues(dialog, `.gg-${form.id}-remote:checked`),
    check: () => element().checked,
    choice: () => element().value,
    text: () => element().value,
  };
  return read[field.kind]();
}

const valuesOf = (form: ActionForm, dialog: HTMLElement): FormValues => Object.fromEntries(form.fields.map((field) => [field.id, valueOf(form, field, dialog)]));

/** The fields that follow another: hidden or off as what is written says, now and at every change. */
function follow(form: ActionForm, dialog: HTMLElement): void {
  const followers = form.fields.filter((field) => field.shown || field.enabled);
  if (!followers.length) return;
  const sync = (): void => {
    const values = valuesOf(form, dialog);
    for (const field of followers) {
      if (field.shown) control(dialog, `.${elementId(form, field)}`).hidden = !field.shown(values);
      if (field.enabled) control(dialog, `#${elementId(form, field)}`).disabled = !field.enabled(values);
    }
  };
  for (const field of form.fields) if (field.kind === 'check' || field.kind === 'choice') control(dialog, `#${elementId(form, field)}`).onchange = sync;
  sync();
}

const ioOf = (params: DialogContext): FormIo => ({
  run: (actionId, actionParams) => gitGraphRunDialogAction(params, actionId, actionParams),
  runEach: (actionId, list) => gitGraphRunDialogActionMulti(params, actionId, list),
  confirm: gitGraphConfirmDestructive,
});

/**
 * Opens a form. Resolves to what its action answered, or null when the user leaves it. `after` runs once it went
 * through, with what was written in the fields.
 */
export function showActionForm(form: ActionForm, params: DialogContext, after?: (values: FormValues, result: ActionResult) => void): Promise<Outcome> {
  const name = form.fields.find((field) => field.kind === 'text' && field.name);
  return new Promise<Outcome>((resolve) => {
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: form.title,
      bodyHtml: bodyOf(form),
      primaryLabel: form.submit,
      primaryDanger: form.danger === true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      ...(name ? { focusSelector: `#${elementId(form, name)}` } : {}),
    });
    follow(form, dialog);
    async function submit(): Promise<void> {
      const values = valuesOf(form, dialog);
      const wrong = form.check?.(values);
      if (wrong) {
        showError(wrong);
        return;
      }
      const result = await form.run(values, ioOf(params));
      if (!result) return;
      if (result.error) {
        showError(result.error);
        return;
      }
      after?.(values, result);
      close();
      resolve(result);
    }
  });
}
