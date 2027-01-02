// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { StyleSheet, TextInput, View, type KeyboardTypeOptions, type TextInputInstance, type TextInputProps } from 'react-native';

import { insertSaid } from '@/dictation/model';
import { ON_COMPUTER } from '@/shell/words';
import { useCapability } from '@/store/connection';
import { isInAField } from './in-a-field';
import { partStyle } from './layout-style';
import { Microphone, MICROPHONE_ROOM, useDictatesIn } from './Microphone';

/** Words are of no use in them. */
const NUMBERS: readonly (KeyboardTypeOptions | undefined)[] = ['number-pad', 'numeric', 'decimal-pad', 'numbers-and-punctuation', 'phone-pad'];

export type VoiceInputProps = TextInputProps & {
  ref?: Ref<TextInputInstance>;
  /** False for what is not said aloud: a pairing link, a date. A password and a number have no microphone either. */
  voice?: boolean;
};

type Selection = { start: number; end: number };

/** Where what was said goes in `text`: in place of what is selected, or at the cursor, or at the end where the field did not say. */
function placeIn(text: string, selection: Selection | null, of: string): Selection {
  const start = Math.min(text.length, selection?.start ?? text.length);
  // What was selected in another text is not what would go.
  return { start, end: selection && of === text ? selection.end : start };
}

/** What is in the field: what its owner says, or what was typed where the owner only gives a first text. */
function useText({ value, defaultValue = '', onChangeText }: TextInputProps) {
  const [own, setOwn] = useState(defaultValue);
  const write = (next: string) => {
    if (value === undefined) setOwn(next);
    onChangeText?.(next);
  };
  return { text: value ?? own, write };
}

function SpokenInput({ ref, style, onSelectionChange, ...props }: TextInputProps & { ref?: Ref<TextInputInstance> }) {
  const input = useRef<TextInputInstance>(null);
  useImperativeHandle(ref, () => input.current!, []);
  const id = `field:${useId()}`;
  const isUsed = useDictatesIn(id);
  const isOffered = (useCapability('get-dictation') && props.editable !== false) || isUsed;
  const [isThere, setIsThere] = useState(false);
  const { text, write } = useText(props);
  const selected = useRef<{ selection: Selection | null; of: string }>({ selection: null, of: '' });
  const { multiline = false, maxLength, onBlur, onEndEditing } = props;
  const put = (said: string) => {
    const { start, end } = placeIn(text, selected.current.selection, selected.current.of);
    const next = insertSaid(text.slice(0, start) + text.slice(end), start, multiline ? said : said.replace(/\s+/g, ' '));
    const written = next.text.slice(0, maxLength);
    const cursor = Math.min(next.cursor, written.length);
    selected.current = { selection: { start: cursor, end: cursor }, of: written };
    write(written);
    // What is saved as the user leaves the field is saved only if they are in it.
    if ((ON_COMPUTER || onBlur || onEndEditing) && !isInAField()) input.current?.focus();
  };
  // The text comes some seconds later: it goes in what the field holds then.
  const latest = useRef(put);
  useEffect(() => {
    latest.current = put;
  });
  const take = useCallback((said: string) => latest.current(said), []);
  const { place, look } = partStyle(style);
  return (
    <View style={[styles.place, place]}>
      <TextInput
        {...props}
        ref={input}
        defaultValue={undefined}
        value={text}
        onChangeText={write}
        onSelectionChange={(event) => {
          selected.current = { selection: event.nativeEvent.selection, of: text };
          onSelectionChange?.(event);
        }}
        style={[look, styles.fill, isOffered && isThere && styles.beside]}
      />
      {isOffered ? <Microphone id={id} take={take} isTall={multiline} background={look.backgroundColor === 'transparent' ? undefined : look.backgroundColor} onThere={setIsThere} /> : null}
    </View>
  );
}

/**
 * React Native's text field with the microphone at its end, wherever the computer writes what is said: a tap opens it,
 * another closes it, and the words go in at the cursor as if they were typed. They are never sent, whatever they say. It
 * takes the place and the look of the field it stands for.
 */
export function VoiceInput({ voice = true, ...props }: VoiceInputProps) {
  return voice && !props.secureTextEntry && !NUMBERS.includes(props.keyboardType) ? <SpokenInput {...props} /> : <TextInput {...props} />;
}

const styles = StyleSheet.create({
  place: { flexDirection: 'row' },
  // As wide as what is around it, or as its text where nothing says.
  fill: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  // Not its end: in a browser the horizontal padding of a field comes before that.
  beside: { paddingRight: MICROPHONE_ROOM },
});
