// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file as text to read and edit.
import { useEffect, useState, type ReactNode } from 'react';
import { useKeys, useShell, useTyping } from '../../ui/hooks';
import { Message, useTheme } from '../../ui/kit';
import { useSyntaxStyle } from '../../ui/syntax';
import { refPath, type FileRef, type OpenedDocument } from './document';
import { FindBar } from './find-bar';
import { useEditor, type Editing } from './use-editor';
import { useFind } from './use-find';
import { useHighlight } from './use-highlight';

type Text = Extract<OpenedDocument, { kind: 'text' }>;

function TextArea({ editing, opened, path, live, line }: Readonly<{ editing: Editing; opened: Text; path: string; live: boolean; line: number }>): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const highlight = useHighlight(editing.area, path);
  useEffect(() => {
    if (line > 0) editing.area.current?.gotoLine(line - 1);
  }, [editing.area, line]);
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

export function Editor({ file, opened, focused, line }: Readonly<{ file: FileRef; opened: Text; focused: boolean; line: number }>): ReactNode {
  const { keysFree } = useShell();
  const editing = useEditor(file, opened);
  const find = useFind(editing.area);
  const [finding, setFinding] = useState(false);
  const live = focused && keysFree && !finding;
  useTyping(live);
  useKeys(focused, [{ key: 'ctrl+s', label: 'save', run: () => void editing.save() }, { key: 'ctrl+f', label: 'find', run: () => setFinding(true) }, { key: 'ctrl+l', label: 'reload', run: () => void editing.reload() }, ...(finding ? [] : [{ key: 'escape', label: 'close', run: editing.close }])]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={[refPath(file), stateText(editing)].filter(Boolean).join('  ')} tone={editing.dirty ? 'warning' : 'muted'} />
      {finding ? <FindBar find={find} focused={focused} close={() => setFinding(false)} /> : null}
      <TextArea editing={editing} opened={opened} path={refPath(file)} live={live} line={line} />
    </box>
  );
}
