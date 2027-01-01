// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Ref } from 'react';
import { StyleSheet, TextInput, type TextInputInstance, type TextInputProps } from 'react-native';

import { sendsOnEnter } from '@/shell/keys';
import { GROWING_FIELD, GROWING_STYLE } from '@/shell/touch';
import { chrome, spacing } from '@/theme';

const LINE = 21;
const MAX_LINES = 5;
const PADDING = 12;

/**
 * The text field of a composer: rounded, at least `minHeight` tall, growing
 * with its text up to five lines and scrolling after that. Return makes a
 * new line; the composer's Send button sends. On a computer Enter sends too
 * (`onSend`), and Shift+Enter makes the new line. As the fields of form.tsx, it
 * never takes the screen over on Android.
 */
export function ComposerField({ minHeight = 44, style, ref, onSend, ...props }: TextInputProps & { minHeight?: number; ref?: Ref<TextInputInstance>; onSend?: () => void }) {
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
      style={[styles.input, GROWING_STYLE, { minHeight }, style]}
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
});
