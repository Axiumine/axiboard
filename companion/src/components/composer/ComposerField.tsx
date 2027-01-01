// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Ref } from 'react';
import { StyleSheet, TextInput, type TextInputInstance, type TextInputProps } from 'react-native';

import { isLowWindow, useWindowHeight } from '@/layout/size';
import { sendsOnEnter } from '@/shell/keys';
import { GROWING_FIELD, GROWING_STYLE } from '@/shell/touch';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, spacing } from '@/theme';

const LINE = 21;
const MAX_LINES = 5;
// A phone on its side with its keyboard open has some 160 dp left: the terminal and the buttons need their part.
const LOW_LINES = 2;
const PADDING = 12;

/**
 * The text field of a composer: rounded, at least `minHeight` tall, growing
 * with its text up to five lines (two in a low window) and scrolling after that. Return makes a
 * new line; the composer's Send button sends. On a computer Enter sends too
 * (`onSend`), and Shift+Enter makes the new line. As the fields of form.tsx, it
 * never takes the screen over on Android.
 */
export function ComposerField({ minHeight = 44, style, ref, onSend, ...props }: TextInputProps & { minHeight?: number; ref?: Ref<TextInputInstance>; onSend?: () => void }) {
  // A computer has no keyboard on its screen to take the room.
  const low = isLowWindow(useWindowHeight()) && !ON_COMPUTER;
  return (
    <TextInput
      ref={ref}
      multiline
      disableFullscreenUI
      {...GROWING_FIELD}
      autoCorrect
      placeholderTextColor={chrome.input.placeholder}
      textAlignVertical="center"
      {...props}
      onKeyPress={
        onSend
          ? (event) => {
              if (sendsOnEnter(event)) onSend();
            }
          : undefined
      }
      style={[styles.input, GROWING_STYLE, { minHeight }, low && styles.low, style]}
    />
  );
}

const styles = StyleSheet.create({
  input: {
    flex: 1,
    maxHeight: LINE * MAX_LINES + PADDING * 2,
    color: chrome.input.text,
    backgroundColor: chrome.input.composer,
    ...chrome.input.frame,
    borderRadius: 16,
    paddingHorizontal: spacing.lg,
    paddingTop: PADDING,
    paddingBottom: PADDING,
    fontSize: 15,
    lineHeight: LINE,
  },
  low: { maxHeight: LINE * LOW_LINES + PADDING * 2 },
});
