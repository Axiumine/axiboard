// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message box under the chat: as many lines as its text, up to six, what completes it above, and the files that go
// with it. Enter sends; Shift+Enter, Alt+Enter and Ctrl+J are a new line. A file dropped on the terminal arrives as its
// path pasted, and goes with the message; so does a picture pasted as bytes.
import { decodePasteBytes, type TextareaOptions, type TextareaRenderable } from '@opentui/core';
import { usePaste } from '@opentui/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useShell, useTyping } from '../../ui/hooks';
import '../../ui/text-keys';
import { useTheme } from '../../ui/theme';
import { useWidth } from '../../ui/use-width';
import { AttachmentStrip } from './chat-attachments';
import type { Composer } from './chat-compose';
import { droppedFiles, pastedPicture } from './chat-files';
import type { Suggestion } from './chat-suggestions';

const MOST_ROWS = 6;
const MOST_SHOWN = 6;

/** The rows a text takes in a box this wide, a few at most. */
export function rowsFor(text: string, width: number): number {
  const rows = text.split('\n').reduce((count, line) => count + Math.max(1, Math.ceil(line.length / Math.max(1, width))), 0);
  return Math.min(MOST_ROWS, rows);
}

const NEW_LINE: NonNullable<TextareaOptions['keyBindings']> = [
  { name: 'return', shift: true, action: 'newline' },
  { name: 'return', meta: true, action: 'newline' },
];

interface ChoicesProps {
  readonly items: readonly Suggestion[];
  readonly active: number;
  readonly pick: (suggestion: Suggestion) => void;
}

/** What completes the text, as many as there is room for, the active one among them. */
function Choices({ items, active, pick }: ChoicesProps): ReactNode {
  const theme = useTheme();
  const from = Math.max(0, Math.min(active - 2, items.length - MOST_SHOWN));
  return (
    <box flexDirection="column" flexShrink={0}>
      {items.slice(from, from + MOST_SHOWN).map((item, offset) => {
        const selected = from + offset === active;
        return (
          <box key={item.id} height={1} flexShrink={0} flexDirection="row" overflow="hidden" backgroundColor={selected ? theme.selected : 'transparent'} onMouseDown={() => pick(item)}>
            <text flexShrink={0} fg={selected ? theme.selectedText : theme.text}>{`${selected ? '›' : ' '} ${item.label} `}</text>
            <text wrapMode="none" truncate fg={theme.muted}>
              {item.detail}
            </text>
          </box>
        );
      })}
    </box>
  );
}

/** What is pasted that is a file or a picture goes with the message; any other paste is text, and the box's. */
function usePastedFiles(live: boolean, composer: Composer): void {
  usePaste((event) => {
    if (!live) return;
    const picture = pastedPicture(event.bytes);
    if (picture) {
      event.preventDefault();
      void composer.files.save(picture);
      return;
    }
    const dropped = droppedFiles(decodePasteBytes(event.bytes));
    if (!dropped) return;
    event.preventDefault();
    composer.files.add(dropped);
  });
}

export interface ComposerBoxProps {
  readonly composer: Composer;
  readonly cli: string;
  /** The view has the keyboard. */
  readonly focused: boolean;
  /** The box has it. */
  readonly writing: boolean;
  /** Settings has Attachments on: pasted files and pictures go with the message. */
  readonly attachments: boolean;
  readonly onPress: () => void;
}

export function ComposerBox({ composer, cli, focused, writing, attachments, onPress }: ComposerBoxProps): ReactNode {
  const theme = useTheme();
  const { keysFree } = useShell();
  const live = focused && keysFree;
  const typing = live && writing;
  useTyping(typing);
  usePastedFiles(live && attachments, composer);
  const area = useRef<TextareaRenderable>(null);
  const { ref, width, measure } = useWidth(60);
  const { text, write, read } = composer;
  // A text that changes from outside the box, as a completion or a draft sent, is shown, the cursor after it. It is read as
  // it is now: what was typed since this was drawn is not put back over.
  useEffect(() => {
    const now = read();
    if (!area.current || area.current.plainText === now) return;
    area.current.setText(now);
    area.current.gotoBufferEnd();
  });
  useEffect(() => {
    area.current?.gotoBufferEnd();
  }, []);
  const changed = (): void => {
    const next = String(area.current?.plainText);
    if (next !== read()) write(next);
  };
  return (
    <box ref={ref} onSizeChange={measure} flexDirection="column" flexShrink={0}>
      <Choices items={composer.suggestions} active={composer.active} pick={composer.pick} />
      <AttachmentStrip paths={composer.files.paths} onRemove={composer.files.remove} />
      {composer.said ? <text fg={theme.info}>{composer.said}</text> : null}
      <box flexDirection="column" flexShrink={0} border={['top']} borderColor={writing ? theme.accent : theme.border} onMouseDown={onPress}>
        <textarea
          ref={area}
          selectionOccupancy="boundary"
          initialValue={text}
          focused={typing}
          height={rowsFor(text, width)}
          keyBindings={NEW_LINE}
          placeholder={writing ? `Message ${cli}…` : `Message ${cli}… (i writes)`}
          textColor={theme.text}
          focusedTextColor={theme.text}
          backgroundColor="transparent"
          focusedBackgroundColor={theme.surface}
          onContentChange={changed}
        />
      </box>
    </box>
  );
}
