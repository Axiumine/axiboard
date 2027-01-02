// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a Git Graph action asks before it runs, in the terminal: the form of the desktop's dialog
// (@axiboard/shared/git-graph-form) as questions. The name first; then the options in a list, each one changed by
// choosing it, with what sends the form at the top; what cannot be undone asks for a yes.
import { isOn, listIn, startValues, textIn, type ActionForm, type FormField, type FormValues } from '@axiboard/shared/git-graph-form';
import type { Choice, Dialogs } from '../../ui/contract';

const SEND = 'send';

/** The fields that can be written now. "Always accept" is left out: here a commit to check out always asks. */
const openFields = (form: ActionForm, values: FormValues): readonly FormField[] => form.fields.filter((field) => field.id !== 'always' && (field.shown?.(values) ?? true) && (field.enabled?.(values) ?? true));

const ticked = (on: boolean, label: string): string => `${on ? '[x]' : '[ ]'} ${label}`;

function choicesOf(field: FormField, values: FormValues): Choice[] {
  switch (field.kind) {
    case 'check':
      return [{ id: field.id, title: ticked(isOn(values, field.id), field.label) }];
    case 'remotes':
      return field.names.map((name) => ({ id: `${field.id}\n${name}`, title: ticked(listIn(values, field.id).includes(name), name) }));
    case 'choice':
      return [{ id: field.id, title: `${field.label}: ${field.options.find((option) => option.value === textIn(values, field.id))?.label ?? ''}` }];
    case 'text':
      return [{ id: field.id, title: `${field.label}: ${textIn(values, field.id)}` }];
  }
}

/** The new value of the field chosen, or null when the user leaves it as it is. */
async function changed(dialogs: Dialogs, field: FormField, asked: { values: FormValues; remote: string | undefined }): Promise<FormValues[string] | null> {
  const { values, remote = '' } = asked;
  switch (field.kind) {
    case 'check':
      return !isOn(values, field.id);
    case 'remotes': {
      const chosen = listIn(values, field.id);
      return chosen.includes(remote) ? chosen.filter((name) => name !== remote) : [...chosen, remote];
    }
    case 'choice':
      return dialogs.pick({ title: field.label, initial: textIn(values, field.id), choices: field.options.map(({ value, label }) => ({ id: value, title: label })) });
    case 'text':
      return dialogs.prompt({ title: field.label, initial: textIn(values, field.id), multiline: field.lines === true });
  }
}

/** The list of the options, until the form is sent or left. */
async function options(dialogs: Dialogs, form: ActionForm, first: FormValues): Promise<FormValues | null> {
  let values = first;
  let at = SEND;
  for (;;) {
    const fields = openFields(form, values);
    const chosen = await dialogs.pick({ title: form.title, initial: at, choices: [{ id: SEND, title: form.submit }, ...fields.flatMap((field) => choicesOf(field, values))] });
    if (chosen === null) return null;
    if (chosen === SEND) {
      const wrong = form.check?.(values);
      if (!wrong) return values;
      dialogs.notice(wrong, 'error');
      continue;
    }
    at = chosen;
    const [id, remote] = chosen.split('\n');
    const field = fields.find((one) => one.id === id);
    const value = field ? await changed(dialogs, field, { values, remote }) : null;
    if (field && value !== null) values = { ...values, [field.id]: value };
  }
}

/** The name the form is about, asked until it will do; null when the user leaves it. */
async function askName(dialogs: Dialogs, form: ActionForm, field: FormField & { kind: 'text' }): Promise<FormValues | null> {
  let initial = field.value;
  for (;;) {
    const name = await dialogs.prompt({ title: form.title, label: field.label, initial });
    if (name === null) return null;
    const values = { ...startValues(form), [field.id]: name };
    const wrong = form.check?.(values);
    if (!wrong) return values;
    dialogs.notice(wrong, 'error');
    initial = name;
  }
}

/** The last yes: with nothing to fill it says what happens, and for what cannot be undone it asks once more. */
function confirmed(dialogs: Dialogs, form: ActionForm, about: string): Promise<boolean> {
  const text = [form.warning ?? form.hint ?? `${form.submit}?`, about].filter(Boolean).join('\n\n');
  return dialogs.confirm({ title: form.title, text, yes: form.submit, danger: form.danger === true });
}

/** Whether a form needs that yes: one with a field to fill does not, unless it throws work away and does not ask itself. */
const needsYes = (form: ActionForm, filled: boolean): boolean => !filled || (form.danger === true && !form.asksAgain);

/** Asks a form. What is written in it once it is sent, or null when the user leaves it. `about` names the row. */
export async function askForm(dialogs: Dialogs, form: ActionForm, about: string): Promise<FormValues | null> {
  const name = form.fields.find((field) => field.kind === 'text' && field.name === true);
  const named = name?.kind === 'text' ? await askName(dialogs, form, name) : startValues(form);
  if (!named) return null;
  const more = openFields(form, named).some((field) => field !== name);
  const values = more ? await options(dialogs, form, named) : named;
  if (!values || !needsYes(form, more || name !== undefined)) return values;
  return (await confirmed(dialogs, form, about)) ? values : null;
}
