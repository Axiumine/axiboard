// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Acting on a shown interface: choosing, writing in a field, pressing a button. What a button or a form says is typed into
// the session as a message, and held while the session asks something; a link asks first.
import { isList } from '@axiboard/shared/is-record';
import { useState } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { useCopy } from '../../ui/clipboard';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { sendMessage } from '../../ui/prompt-waiting';
import { messageLine } from '../../ui/session-input';
import { isChosen, shownValue } from './ui-forms';
import { press, type Shown } from './ui-model';
import { list, str, valueKey, valueOf, type Button, type Control, type Field, type Option, type UiState } from './ui-types';

/** What a field holds once a choice of it is pressed: it alone, or one more or one less where several can be. */
export function choose(value: unknown, field: Field, option: Option): unknown {
  const was = isChosen(value, field, option);
  if (field.record) return { ...fieldsOf(value), [option.value]: !was };
  if (field.kind !== 'many') return option.value;
  return was ? list(value).filter((one) => one !== option.value) : [...list(value), option.value];
}

const writing = (state: UiState, field: Field, value: unknown): UiState => ({
  ...state,
  values: { ...state.values, [valueKey(field)]: value },
  vars: field.binding ? { ...state.vars, [field.binding]: value } : state.vars,
});

/** What is written for a field, as it is kept; undefined when it cannot be read as one. */
function read(dialogs: Dialogs, field: Field, text: string): unknown {
  if (field.kind === 'date') {
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) return date;
    dialogs.notice('Write the date as YYYY-MM-DD.', 'error');
    return undefined;
  }
  if (field.kind !== 'slider') return text;
  if (text.trim() && Number.isFinite(Number(text))) return [Number(text)];
  dialogs.notice('Write a number.', 'error');
  return undefined;
}

/** What the prompt of a field starts with. A password is written anew. */
function started(value: unknown, field: Field): string {
  if (field.kind === 'secret') return '';
  if (value instanceof Date) return shownValue(value, field);
  return str(isList(value) ? value[0] : value);
}

async function ask(dialogs: Dialogs, field: Field, value: unknown): Promise<unknown> {
  if (field.kind === 'select') {
    const choices = field.options.map((option) => ({ id: option.value, title: option.label, disabled: option.off }));
    return (await dialogs.pick({ title: field.label, choices, initial: str(value) })) ?? undefined;
  }
  const text = await dialogs.prompt({ title: field.label, label: field.placeholder, verb: 'set', initial: started(value, field), multiline: field.kind === 'area', secret: field.kind === 'secret' });
  return text === null ? undefined : read(dialogs, field, text);
}

/** Without the values written in the fields whose $variable the press changed: they follow the variable again. */
function after(state: UiState, vars: UiState['vars'], fields: readonly Field[]): UiState {
  const changed = new Set(fields.filter((field) => field.binding && vars[field.binding] !== state.vars[field.binding]).map(valueKey));
  return { ...state, vars, values: Object.fromEntries(Object.entries(state.values).filter(([key]) => !changed.has(key))) };
}

export interface Acting {
  /** '' when there is none. */
  readonly sessionId: string;
  readonly declarations: Shown['declarations'];
}

export function useUiState({ sessionId, declarations }: Acting) {
  const { link, dialogs } = useShell();
  const copy = useCopy();
  const [state, setState] = useState<UiState>({ vars: declarations, values: {}, picked: {} });
  const send = async (text: string): Promise<void> => {
    if (!sessionId) dialogs.notice('Not sent: there is no session to send it to.', 'error');
    else if (await sendMessage({ link, dialogs }, { current: sessionId }, messageLine(text))) dialogs.notice('The answer was sent to the session.');
  };
  const openLink = async (url: string): Promise<void> => {
    const said = `${url}\nA terminal opens no browser: the address goes to your clipboard.`;
    if (await dialogs.confirm({ title: 'Open this link?', text: said, yes: 'Copy link' })) copy(url);
  };
  const button = async (control: Button, shown: Shown): Promise<void> => {
    const pressed = press(control, shown);
    if (pressed.refused !== null) {
      dialogs.notice(pressed.refused, 'error');
      return;
    }
    setState((was) => after(was, pressed.vars, shown.fields));
    if (pressed.open !== null) await openLink(pressed.open);
    if (pressed.send !== null) await send(pressed.send);
  };
  const write = async (field: Field): Promise<void> => {
    const value = await ask(dialogs, field, valueOf(state, field));
    if (value !== undefined) setState((was) => writing(was, field, value));
  };
  const act = async (control: Control, shown: Shown): Promise<void> => {
    if (control.kind === 'button') await button(control, shown);
    else if (control.kind === 'field') await write(control.field);
    else if (control.kind === 'option') setState((was) => writing(was, control.field, choose(valueOf(was, control.field), control.field, control.option)));
    else if (control.kind === 'pick') setState((was) => ({ ...was, picked: { ...was.picked, [control.group]: control.value } }));
    else setState((was) => ({ ...was, vars: { ...was.vars, [control.variable]: false } }));
  };
  return { state, act };
}
