// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of a file to edit: line numbers, syntax colours, and a sign beside each line that differs (use-marks.ts).
import type { MouseEvent, TextareaRenderable } from '@opentui/core';
import type { LanguageName } from '@axiboard/shared/code-languages';
import { useEffect, type ReactNode, type RefObject } from 'react';
import { RIGHT_BUTTON } from '../../ui/mouse';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { useSyntaxStyle } from '../../ui/syntax';
import { useTheme } from '../../ui/theme';
import { useHighlight } from './use-highlight';
import type { Marks } from './use-marks';

export interface CodeAreaProps {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly initial: string;
  /** The file's path, which says its language. */
  readonly path: string;
  readonly live: boolean;
  readonly marks: Marks;
  readonly onChange: () => void;
  /** Where to start, from 1; 0 for the top. */
  readonly line: number;
  readonly column?: number | undefined;
  /** Chosen by hand; else the file's own. */
  readonly language?: LanguageName | undefined;
  readonly wrap?: boolean | undefined;
  /** Painted over the colours. */
  readonly over?: ((area: TextareaRenderable) => void) | undefined;
  /** The cursor or the selection moved. */
  readonly onCursor?: (() => void) | undefined;
  /** A right click on the text. */
  readonly onMenu?: (() => void) | undefined;
}

const nothing = (): void => undefined;

export function CodeArea({ area, initial, path, live, marks, onChange, line, column = 0, language, wrap = false, over, onCursor = nothing, onMenu = nothing }: CodeAreaProps): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const highlight = useHighlight(area, path, { language, extra: over });
  // What is painted over changed: painted again.
  useEffect(() => highlight(), [highlight, over]);
  const press = (event: MouseEvent): void => {
    if (event.button === RIGHT_BUTTON) onMenu();
  };
  useEffect(() => {
    if (line <= 0) return;
    area.current?.gotoLine(line - 1);
    if (column > 1) area.current?.setCursor(line - 1, column - 1);
  }, [area, line, column]);
  return (
    <line-number fg={theme.muted} paddingRight={1} lineSigns={marks.signs} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <textarea
        ref={area}
        initialValue={initial}
        focused={live}
        syntaxStyle={style}
        wrapMode={wrap ? 'word' : 'none'}
        flexGrow={1}
        onMouseDown={press}
        textColor={theme.text}
        focusedTextColor={theme.text}
        onContentChange={() => {
          onChange();
          marks.changed();
          highlight();
        }}
        onCursorChange={(event) => {
          marks.moved(event.line);
          onCursor();
        }}
      />
    </line-number>
  );
}

const MOST_REPLACED = 5;

/** Under the text: the lines the change under the cursor replaced, and why there are no marks. */
export function MarkNotes({ marks }: Readonly<{ marks: Marks }>): ReactNode {
  const theme = useTheme();
  const { replaced, tooMany } = marks;
  const more = replaced.length - MOST_REPLACED;
  return (
    <box flexDirection="column" flexShrink={0}>
      {tooMany ? <Message text="Too many changes to mark." tone="warning" /> : null}
      {replaced.length ? <Message text="Before this change:" /> : null}
      {replaced.slice(0, MOST_REPLACED).map((line, at) => (
        <text key={at} fg={theme.danger} wrapMode="none" truncate>
          {` - ${plainText(line)}`}
        </text>
      ))}
      {more > 0 ? <Message text={`… ${more} more lines`} /> : null}
    </box>
  );
}
