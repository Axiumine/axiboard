// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file as text to read and edit.
import { useEffect, useState, type ReactNode } from 'react';
import { useKeys, useShell, useTyping } from '../../ui/hooks';
import { useTheme } from '../../ui/kit';
import { useSyntaxStyle } from '../../ui/syntax';
import { refPath, type FileRef, type OpenedDocument } from './document';
import { FindBar } from './find-bar';
import { useEditor, type Editing } from './use-editor';
import { useFind } from './use-find';
import { useHighlight } from './use-highlight';

type Text = Extract<OpenedDocument, { kind: 'text' }>;

interface Place {
  /** From 1; 0 for none. */
  readonly line: number;
  readonly column?: number | undefined;
}

function TextArea({ editing, opened, path, live, line, column = 0 }: Readonly<{ editing: Editing; opened: Text; path: string; live: boolean } & Place>): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const highlight = useHighlight(editing.area, path);
  useEffect(() => {
    if (line <= 0) return;
    editing.area.current?.gotoLine(line - 1);
    if (column > 1) editing.area.current?.setCursor(line - 1, column - 1);
  }, [editing.area, line, column]);
  return (
    <line-number fg={theme.muted} paddingRight={1} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <textarea
        ref={editing.area}
        initialValue={opened.content}
        focused={live}
        syntaxStyle={style}
        wrapMode="none"
        flexGrow={1}
        textColor={theme.text}
        focusedTextColor={theme.text}
        onContentChange={() => {
          editing.changed();
          highlight();
        }}
      />
    </line-number>
  );
}

function stateText({ saving, dirty }: Editing): string {
  if (saving) return 'Saving…';
  return dirty ? '● Not saved' : '';
}

/** One line, however long the path is: what is not saved is said before it. */
function Title({ text, dirty }: Readonly<{ text: string; dirty: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <box height={1} flexShrink={0} paddingLeft={1} overflow="hidden">
      <text wrapMode="none" truncate fg={dirty ? theme.warning : theme.muted}>
        {text}
      </text>
    </box>
  );
}

export function Editor({ file, opened, focused, line, column }: Readonly<{ file: FileRef; opened: Text; focused: boolean } & Place>): ReactNode {
  const { keysFree } = useShell();
  const editing = useEditor(file, opened);
  const find = useFind(editing.area);
  const [finding, setFinding] = useState(false);
  const live = focused && keysFree && !finding;
  useTyping(live);
  useKeys(focused, [{ key: 'ctrl+s', label: 'save', run: () => void editing.save() }, { key: 'ctrl+f', label: 'find', run: () => setFinding(true) }, { key: 'ctrl+l', label: 'reload', run: () => void editing.reload() }, ...(finding ? [] : [{ key: 'escape', label: 'close', run: editing.close }])]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Title text={[stateText(editing), 'filePath' in file ? file.filePath : file.path].filter(Boolean).join('  ')} dirty={editing.dirty} />
      {finding ? <FindBar find={find} focused={focused} close={() => setFinding(false)} /> : null}
      <TextArea editing={editing} opened={opened} path={refPath(file)} live={live} line={line} column={column} />
    </box>
  );
}
