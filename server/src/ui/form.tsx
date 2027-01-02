// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A form of text fields, choices and switches. Tab goes from one to the next, ctrl+s sends it.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { KeyBinding } from './contract';
import { nextChoice, valuesOf, type Field, type FormValues } from './form-model';
import { useKeys } from './hooks';
import { TextField } from './text-field';
import { useTheme } from './theme';

export type { Field, FormValues } from './form-model';

export interface FormProps {
  readonly fields: readonly Field[];
  readonly focused: boolean;
  /** Without it the form has no button to send it, as a page of settings that saves at once. */
  readonly onSubmit?: ((values: FormValues) => void) | undefined;
  readonly onCancel?: (() => void) | undefined;
  /** Each change, with the field that changed. */
  readonly onChange?: ((values: FormValues, id: string) => void) | undefined;
  readonly submitLabel?: string | undefined;
}

interface FormState {
  readonly values: FormValues;
  readonly at: number;
  readonly set: (id: string, value: string | boolean) => void;
  readonly go: (at: number) => void;
}

/** What a field shows before the user changes it follows the fields given. */
function useForm(props: FormProps): FormState {
  const [changed, setChanged] = useState<FormValues>({});
  const [at, setAt] = useState(0);
  const values = { ...valuesOf(props.fields), ...changed };
  return {
    values,
    at: Math.min(at, props.fields.length - 1),
    set: (id, value) => {
      setChanged((was) => ({ ...was, [id]: value }));
      props.onChange?.({ ...values, [id]: value }, id);
    },
    go: (to) => setAt((to + props.fields.length) % props.fields.length),
  };
}

function choiceKeys(field: Exclude<Field, { kind: 'text' }>, form: FormState): KeyBinding[] {
  const value = form.values[field.id];
  if (field.kind === 'switch') {
    // nosemgrep: ajinabraham.njsscan.headers.header_injection.generic_header_injection -- a value of a form in the terminal, not a header of an answer
    const flip = (): void => form.set(field.id, value !== true);
    return ['space', 'left', 'right', 'return'].map((key) => ({ key, label: 'switch', run: flip }));
  }
  // nosemgrep: ajinabraham.njsscan.headers.header_injection.generic_header_injection -- a value of a form in the terminal, not a header of an answer
  const step = (by: 1 | -1) => (): void => form.set(field.id, nextChoice(field.choices, String(value), by));
  return [
    { key: 'left', label: 'change', run: step(-1) },
    { key: 'right', label: 'change', run: step(1) },
    { key: 'space', run: step(1) },
  ];
}

/** A text of one line: enter goes to the next field, and sends the form from the last. */
function lineKeys(form: FormState, last: boolean, send: (() => void) | null): KeyBinding[] {
  return [{ key: 'return', run: () => (last && send ? send() : form.go(form.at + 1)) }];
}

/** The keys of the field that has the keyboard. */
function fieldKeys(field: Field, form: FormState, { last, send }: { last: boolean; send: (() => void) | null }): KeyBinding[] {
  if (field.kind === 'text' && field.multiline) return [];
  const around: KeyBinding[] = [
    { key: 'up', run: () => form.go(form.at - 1) },
    { key: 'down', run: () => form.go(form.at + 1) },
  ];
  return [...around, ...(field.kind === 'text' ? lineKeys(form, last, send) : choiceKeys(field, form))];
}

function formKeys(props: FormProps, form: FormState): KeyBinding[] {
  const { onSubmit, onCancel, submitLabel = 'save' } = props;
  const field = props.fields[form.at];
  const send = onSubmit ? (): void => onSubmit(form.values) : null;
  const keys: KeyBinding[] = [
    { key: 'tab', label: 'next field', run: () => form.go(form.at + 1) },
    { key: 'shift+tab', run: () => form.go(form.at - 1) },
  ];
  if (field) keys.push(...fieldKeys(field, form, { last: form.at === props.fields.length - 1, send }));
  // What a form is for: the last to be left out of a short line of keys.
  if (send) keys.push({ key: 'ctrl+s', label: submitLabel.toLowerCase(), lead: true, run: send });
  if (onCancel) keys.push({ key: 'escape', label: 'cancel', run: onCancel });
  return keys;
}

const SWITCH: Readonly<Record<string, string>> = { true: '[x] On', false: '[ ] Off' };

function Value({ field, form, live }: Readonly<{ field: Field; form: FormState; live: boolean }>): ReactNode {
  const theme = useTheme();
  const value = form.values[field.id];
  if (field.kind === 'text') {
    return <TextField value={String(value)} onChange={(next) => form.set(field.id, next)} focused={live} secret={field.secret} multiline={field.multiline} placeholder={field.placeholder} />;
  }
  const shown = field.kind === 'choice' ? `‹ ${field.choices.find((choice) => choice.id === value)?.title ?? String(value)} ›` : SWITCH[String(value === true)];
  return (
    <text fg={live ? theme.selectedText : theme.text} bg={live ? theme.selected : 'transparent'}>
      {shown}
    </text>
  );
}

/** Scrolls the form to the field that has the keyboard. */
function useFollowField(id: string) {
  const box = useRef<ScrollBoxRenderable>(null);
  useEffect(() => box.current?.scrollChildIntoView(id, { align: 'nearest' }), [id]);
  return box;
}

function Line({ field, form, focused, at, id }: Readonly<{ field: Field; form: FormState; focused: boolean; at: number; id: string }>): ReactNode {
  const theme = useTheme();
  const here = at === form.at;
  return (
    <box id={id} flexDirection="column" flexShrink={0} onMouseDown={() => form.go(at)}>
      <text fg={here && focused ? theme.accent : theme.muted}>{`${here && focused ? '› ' : '  '}${field.label}`}</text>
      <box flexDirection="row" paddingLeft={2}>
        <Value field={field} form={form} live={focused && here} />
      </box>
      {field.help ? (
        <box paddingLeft={2}>
          <text fg={theme.muted}>{field.help}</text>
        </box>
      ) : null}
    </box>
  );
}

export function Form(props: FormProps): ReactNode {
  const theme = useTheme();
  const form = useForm(props);
  const { fields, focused, onSubmit, submitLabel = 'Save' } = props;
  useKeys(focused, formKeys(props, form));
  const prefix = useId();
  const box = useFollowField(`${prefix}${form.at}`);
  return (
    <scrollbox ref={box} flexGrow={1} flexShrink={1} minHeight={1}>
      {fields.map((field, at) => (
        <Line key={field.id} id={`${prefix}${at}`} field={field} form={form} focused={focused} at={at} />
      ))}
      {onSubmit ? (
        <box flexShrink={0} flexDirection="row" paddingLeft={2} paddingTop={1}>
          <text fg={theme.selectedText} bg={theme.selected} onMouseDown={() => onSubmit(form.values)}>{` ${submitLabel} (ctrl+s) `}</text>
        </box>
      ) : null}
    </scrollbox>
  );
}
