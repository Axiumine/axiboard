// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A field to write in: one line, many, or a secret that shows as dots.
//
// Every text area and input of the program has `selectionOccupancy="boundary"`: the caret stands between two characters,
// as in the desktop app, so a selection is what lies between its two places. Left alone, OpenTUI takes the character under
// the cursor too, and what is typed, cut or deleted then takes one more than the user chose.
import { decodePasteBytes, type InputRenderable, type TextareaRenderable } from '@opentui/core';
import { useKeyboard, usePaste } from '@opentui/react';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useShell, useTyping } from './hooks';
import { asTyped, withLf } from './line-endings';
import { showText } from './text-keys';
import { useTheme } from './theme';

export interface TextFieldProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly focused: boolean;
  readonly secret?: boolean | undefined;
  readonly multiline?: boolean | undefined;
  readonly placeholder?: string | undefined;
  /** For a field of many lines: it takes the height of its place, not only that of its lines. */
  readonly grow?: boolean | undefined;
  /** For a field of many lines: it opens at its first line, as a text to read before it is used. */
  readonly atStart?: boolean | undefined;
  /** For a field of one line: with each new number, what is written is selected, so that typing replaces it. */
  readonly selected?: number | undefined;
}

/** OpenTUI's input takes 1000 characters unless told: a field takes what is pasted into it. */
export const MOST_CHARACTERS = 1_000_000;

/** OpenTUI's input shows what is written: a secret keeps its own text and draws a dot for each character. */
function SecretField({ value, onChange, focused }: TextFieldProps): ReactNode {
  const theme = useTheme();
  const latest = useRef(value);
  latest.current = value;
  const write = (next: string): void => {
    latest.current = next;
    onChange(next);
  };
  useKeyboard((key) => {
    if (!focused) return;
    if (key.name === 'backspace') write(Array.from(latest.current).slice(0, -1).join(''));
    else if (key.ctrl && key.name === 'u') write('');
    else if (!key.ctrl && !key.meta && Array.from(key.sequence).length === 1 && key.sequence >= ' ' && key.sequence !== '\x7f') write(latest.current + key.sequence);
  });
  usePaste((event) => {
    if (focused) write(latest.current + decodePasteBytes(event.bytes).replace(/[\r\n]/g, ''));
  });
  return (
    <box height={1} flexGrow={1} backgroundColor={theme.surface}>
      <text fg={theme.text}>{`${'•'.repeat(Array.from(value).length)}${focused ? '▏' : ''}`}</text>
    </box>
  );
}

/**
 * OpenTUI's input and textarea also tell of a text the code puts in them: only what differs from the value given is
 * a change the user made.
 */
function useWritten({ value, onChange }: TextFieldProps): (next: string) => void {
  const given = useRef(value);
  given.current = value;
  return (next) => {
    // A textarea has LF alone: the value keeps its own line ends.
    const typed = asTyped(next, given.current);
    if (typed === given.current) return;
    given.current = typed;
    onChange(typed);
  };
}

/** A field of many lines shows the lines written in it and one to go on, from three to eight. */
export const linesShown = (text: string): number => Math.min(8, Math.max(3, text.split('\n').length + 1));

function ManyLines(props: TextFieldProps): ReactNode {
  const { value, focused, placeholder } = props;
  const written = useWritten(props);
  const theme = useTheme();
  const area = useRef<TextareaRenderable>(null);
  const first = useRef(value);
  // A view that changes the text, as one that puts in it what it read, is shown.
  useEffect(() => {
    if (area.current && area.current.plainText !== withLf(value)) showText(area.current, value);
  }, [value]);
  // The cursor starts after what is there, as in a field of one line; with atStart, before it.
  const atEnd = useRef(!props.atStart);
  useEffect(() => {
    if (atEnd.current) area.current?.gotoBufferEnd();
  }, []);
  return (
    <textarea
      ref={area}
      selectionOccupancy="boundary"
      initialValue={first.current}
      focused={focused}
      {...(props.grow ? {} : { height: linesShown(value) })}
      flexGrow={1}
      placeholder={placeholder ?? ''}
      textColor={theme.text}
      focusedTextColor={theme.text}
      backgroundColor={theme.surface}
      focusedBackgroundColor={theme.surface}
      onContentChange={() => written(String(area.current?.plainText))}
    />
  );
}

/** By its characters: OpenTUI's own selectAll goes by places on the screen, which a field just made has not yet. */
function selectAllOf(field: InputRenderable): void {
  field.gotoBufferEnd();
  field.setSelection(0, field.cursorOffset);
}

/** The input of one line, with what is written in it selected when asked. */
function useSelected(selected: number | undefined): RefObject<InputRenderable | null> {
  const input = useRef<InputRenderable>(null);
  useEffect(() => {
    if (selected !== undefined && input.current) selectAllOf(input.current);
  }, [selected]);
  return input;
}

export function TextField(props: TextFieldProps): ReactNode {
  const theme = useTheme();
  const { keysFree } = useShell();
  const live = props.focused && keysFree;
  useTyping(live);
  const written = useWritten(props);
  const input = useSelected(props.selected);
  if (props.secret) return <SecretField {...props} focused={live} />;
  if (props.multiline) return <ManyLines {...props} focused={live} />;
  return <input ref={input} selectionOccupancy="boundary" flexGrow={1} focused={live} maxLength={MOST_CHARACTERS} value={props.value} placeholder={props.placeholder ?? ''} onInput={written} textColor={theme.text} focusedTextColor={theme.text} backgroundColor={theme.surface} focusedBackgroundColor={theme.surface} />;
}
