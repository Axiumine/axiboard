// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file as text to read and edit.
import { useEffect, useState, type ReactNode } from 'react';
import type { ViewTarget } from '../../ui/contract';
import { escapeIsHeld, useKeys, useShell, useTyping } from '../../ui/hooks';
import { DiffView, Message, useTheme } from '../../ui/kit';
import { withLf } from '../../ui/line-endings';
import { useSyntaxStyle } from '../../ui/syntax';
import { useFileAgents } from '../agents/file-agents';
import { unifiedDiff } from '../alerts/changes-view';
import { refPath, type FileRef } from './document';
import { FindBar } from './find-bar';
import type { Disk, Text } from './use-disk';
import { useEditor, type Editing } from './use-editor';
import { useFind } from './use-find';
import { useHighlight } from './use-highlight';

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

/** The file on disk and the text here, as one diff; Escape goes back to the text. */
function Compare({ path, disk, mine, focused, back }: Readonly<{ path: string; disk: string; mine: string; focused: boolean; back: () => void }>): ReactNode {
  useKeys(focused, [
    {
      key: 'escape',
      label: 'back to the text',
      // While the find of the diff is open, Escape is its own.
      run: () => {
        if (!escapeIsHeld()) back();
      },
    },
  ]);
  const diff = unifiedDiff({ oldFilePath: path, oldContent: disk, newContent: mine });
  return diff ? <DiffView diff={diff} path={path} focused={focused} /> : <Message text="Too many changes to show here." />;
}

/** That the file changed on disk under the edits, and the two compared once that is asked for. */
function OnDisk({ disk, path, mine, focused }: Readonly<{ disk: Disk; path: string; mine: () => string; focused: boolean }>): ReactNode {
  const { changed, comparing, back } = disk;
  if (!changed) return null;
  return (
    <>
      <Message text="Changed on disk. ctrl+l: reload it, keep yours or compare." tone="warning" />
      {/* The text of the field has LF alone: a file with CRLF would differ on every line. */}
      {comparing ? <Compare path={path} disk={withLf(changed.content)} mine={mine()} focused={focused} back={back} /> : null}
    </>
  );
}

const shownPath = (file: FileRef): string => ('filePath' in file ? file.filePath : file.path);

export function Editor({ file, opened, focused, line, column, about }: Readonly<{ file: FileRef; opened: Text; focused: boolean; about: ViewTarget } & Place>): ReactNode {
  const { keysFree } = useShell();
  const editing = useEditor(file, opened);
  const find = useFind(editing.area);
  const [finding, setFinding] = useState(false);
  // The comparison stands in the place of the text, and has its keys.
  const compared = editing.disk.comparing;
  const live = focused && keysFree && !finding && !compared;
  useTyping(live);
  // The comparison has a find of its own.
  const textFind = compared ? [] : [{ key: 'ctrl+f', label: 'find', run: () => setFinding(true) }];
  // "Ask an agent" about the selected text, and "Who changed it", as the desktop's menus of the editor.
  const agents = useFileAgents(focused, { path: refPath(file), about, selected: () => String(editing.area.current?.getSelectedText()) });
  useKeys(focused, [{ key: 'ctrl+s', label: 'save', run: () => void editing.save() }, ...textFind, ...agents, { key: 'ctrl+l', label: 'reload', run: () => void editing.reload() }, ...(finding || compared ? [] : [{ key: 'escape', label: 'close', run: editing.close }])]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Title text={[stateText(editing), shownPath(file)].filter(Boolean).join('  ')} dirty={editing.dirty} />
      <OnDisk disk={editing.disk} path={refPath(file)} mine={editing.text} focused={focused} />
      {finding ? <FindBar find={find} focused={focused} close={() => setFinding(false)} /> : null}
      {/* The text stays drawn, out of sight, with what is typed in it. */}
      <box visible={!compared} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <TextArea editing={editing} opened={opened} path={refPath(file)} live={live} line={line} column={column} />
      </box>
    </box>
  );
}
