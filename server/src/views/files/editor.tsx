// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file as text to read and edit: a sign beside each line changed from what git has staged, the desktop's commands on
// the text, several cursors, Vim mode and the status line.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { KeyBinding, ViewTarget } from '../../ui/contract';
import { escapeIsHeld, useKeys, useShell, useUnsaved } from '../../ui/hooks';
import { DiffView, Message, useTheme } from '../../ui/kit';
import { withLf } from '../../ui/line-endings';
import { plainText } from '../../ui/plain-text';
import { createStore, type Store } from '../../ui/store';
import { useFileAgents } from '../agents/file-agents';
import { unifiedDiff } from '../alerts/changes-view';
import { CodeArea, MarkNotes } from './code-area';
import { CodeFrame, CodeStatus } from './code-frame';
import { refName, refPath, type FileRef } from './document';
import type { EditorCommand } from './editor-commands';
import type { Draft } from './editor-drafts';
import { withBox } from './editor-doc';
import { AT_TOP, cursorOf, EditorStatus, type CursorAt } from './editor-status';
import { FindBar } from './find-bar';
import { usePreview } from './preview/use-preview';
import { useCodeIntel } from './use-code-intel';
import type { Disk, Text } from './use-disk';
import { useEditor, type Editing } from './use-editor';
import { useEditorActions } from './use-editor-actions';
import { useEditorModes } from './use-editor-modes';
import { useEditorSettings } from './use-editor-settings';
import { useFind } from './use-find';
import { useMarkBase } from './use-mark-base';
import { useChangeMarks } from './use-marks';

interface Place {
  /** From 1; 0 for none. */
  readonly line: number;
  readonly column?: number | undefined;
}

/** What the tabs ask of the editor of a file. */
export interface EditorHandle {
  readonly isDirty: () => boolean;
  readonly save: () => Promise<boolean>;
  readonly discard: () => void;
  /** The text as a save would write it. */
  readonly content: () => string;
  /** Where the cursor is, from 1. */
  readonly place: () => { line: number; column: number };
  readonly goTo: (line: number, column: number) => void;
}

/** An editor in a tab: leaving it keeps its text, and the tabs ask at a close. */
export interface InTab {
  readonly register: (handle: EditorHandle) => () => void;
  readonly commands: readonly EditorCommand[];
  /** Called before the cursor jumps. */
  readonly jumping: () => void;
  /** For a file with no name yet: saving asks where. */
  readonly saveAs?: ((content: string, discard: () => void) => Promise<boolean>) | undefined;
  /** Whether the text differs from the file's, and whether its copy is not kept. */
  readonly said: (dirty: boolean, unkept: boolean) => void;
}

type EditorProps = Readonly<{ file: FileRef; opened: Text; draft: Draft | null; focused: boolean; about: ViewTarget; tab?: InTab | undefined } & Place>;

/** A comparison, with the disk or with the other window, stands in the place of the text. */
const comparingOf = ({ disk, kept }: Editing): boolean => disk.comparing || kept.comparing;

/** Whether the unsaved text is in no copy now: it could not be written, or another window's change waits. */
const unkeptOf = ({ kept }: Editing): boolean => kept.failed !== null || kept.clash !== null;

function stateText(editing: Editing): string {
  if (editing.saving) return 'Saving…';
  if (!editing.dirty) return '';
  return unkeptOf(editing) ? '● Not saved, no copy kept' : '● Not saved';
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

/** That another window changed the text while something typed here waited, and the two compared once that is asked. */
function OtherWindow({ kept, path, mine, focused }: Readonly<{ kept: Editing['kept']; path: string; mine: () => string; focused: boolean }>): ReactNode {
  const { clash, comparing, back } = kept;
  if (!clash) return null;
  return (
    <>
      <Message text="Changed in another window. ctrl+l: keep yours, take it or compare." tone="warning" />
      {comparing ? <Compare path={path} disk={withLf(clash.content)} mine={mine()} focused={focused} back={back} /> : null}
    </>
  );
}

/** The tabs learn how to ask this editor about its text, for as long as it is there, and whether it is saved. */
function useHandle(tab: InTab | undefined, editing: Editing, at: Store<CursorAt>): void {
  const latest = useRef(editing);
  latest.current = editing;
  const register = tab?.register;
  useEffect(
    () =>
      register?.({
        isDirty: () => latest.current.isDirty(),
        save: () => latest.current.save(),
        discard: () => latest.current.discard(),
        content: () => latest.current.content(),
        place: () => at.get(),
        goTo: (line, column) =>
          withBox(latest.current.area.current, (box) => {
            box.gotoLine(line - 1);
            box.setCursor(line - 1, column - 1);
          }),
      }),
    [register, at],
  );
  const said = tab?.said;
  const unkept = unkeptOf(editing);
  useEffect(() => said?.(editing.dirty, unkept), [said, editing.dirty, unkept]);
}

/** What is said of the text above it: saved or not, and its path. A view with no tabs asks before it is left unsaved. */
function useSaid(file: FileRef, editing: Editing, tab: InTab | undefined): string {
  // With tabs the text is kept while it is away: only one that could not be kept is asked about.
  const asks = editing.dirty && (!tab || unkeptOf(editing));
  useUnsaved(asks ? `your edits of ${plainText(refName(file))}` : null);
  return [stateText(editing), shownPath(file)].filter(Boolean).join('  ');
}

/** An editor with no tabs around it: nothing of theirs to offer. */
const ALONE: Pick<InTab, 'commands' | 'jumping'> = { commands: [], jumping: () => undefined };

/** Where the cursor is, for the status line and for the tab to come back to; the tabs learn of this editor too. */
function useCursorPlace(tab: InTab | undefined, editing: Editing): { at: Store<CursorAt>; moved: () => void } {
  const [at] = useState(() => createStore(AT_TOP));
  useHandle(tab, editing, at);
  return { at, moved: () => at.set(() => cursorOf(editing.area.current)) };
}

interface Previewed {
  readonly file: FileRef;
  readonly about: ViewTarget;
  readonly focused: boolean;
  readonly opened: Text;
  readonly editing: Editing;
}

/** Markdown, JSON and HTML: their preview stands where the text is. */
function usePreviewed({ file, about, focused, opened, editing }: Previewed): ReturnType<typeof usePreview> {
  const { navigation } = useShell();
  const { area } = editing;
  return usePreview({
    file,
    about,
    focused: focused && !comparingOf(editing),
    fresh: opened.missing === true && opened.content === '',
    text: () => area.current?.plainText ?? editing.initial,
    jump: (to, col) => withBox(area.current, (box) => box.setCursor(to - 1, col - 1)),
    changed: editing.changed,
    close: () => navigation.close(),
  });
}

/** The marks of the changed lines, the agents' commands, and the keys of both and of the preview. */
function useAround({ file, about, focused, opened, editing }: Previewed, preview: ReturnType<typeof usePreview>): { marks: ReturnType<typeof useChangeMarks>; keys: KeyBinding[] } {
  const { area } = editing;
  const agents = useFileAgents(focused, { path: refPath(file), about, selected: () => String(area.current?.getSelectedText()) });
  const marks = useChangeMarks(area, useMarkBase({ file, focused }, opened, editing.lastSave));
  // Where the text is out of sight, no key of its marks changes it.
  return { marks, keys: [...agents, ...preview.keys, ...(comparingOf(editing) || preview.on ? [] : marks.keys)] };
}

/** The text, its marks and its status line, with all that acts on them. */
export function Editor({ file, opened, draft, focused, line, column, about, tab }: EditorProps): ReactNode {
  const { keysFree, navigation } = useShell();
  const editing = useEditor({ file, opened, draft }, tab?.saveAs);
  const { area } = editing;
  const title = useSaid(file, editing, tab);
  const settings = useEditorSettings(refPath(file), opened.content);
  const find = useFind(area);
  const [finding, setFinding] = useState(false);
  // The comparison stands in the place of the text, and has its keys and a find of its own.
  const compared = comparingOf(editing);
  const previewed = { file, about, focused, opened, editing };
  const preview = usePreviewed(previewed);
  const hidden = compared || preview.on;
  const live = focused && keysFree && !finding && !hidden;
  const openFind = (): void => {
    preview.source();
    setFinding(true);
  };
  const { cursors, vim } = useEditorModes({ editing, settings, live, find, openFind });
  const { marks, keys } = useAround(previewed, preview);
  const { at, moved } = useCursorPlace(tab, editing);
  const { commands, jumping } = tab ?? ALONE;
  const busy = finding || hidden;
  const code = useCodeIntel({ file, opened, area, live, busy, about, eol: editing.eol, indentation: settings.indent, language: settings.language, save: editing.save, jumping });
  const menu = useEditorActions({ area, focused, editing, settings, cursors, vim, busy, jumping, more: [...commands, ...code.commands], keys, find: openFind, close: () => navigation.close() });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Title text={title} dirty={editing.dirty} />
      <OtherWindow kept={editing.kept} path={refPath(file)} mine={editing.text} focused={focused} />
      <OnDisk disk={editing.disk} path={refPath(file)} mine={editing.text} focused={focused} />
      {finding ? <FindBar find={find} focused={focused} close={() => setFinding(false)} /> : null}
      {preview.node}
      {/* The text stays drawn, out of sight, with what is typed in it. */}
      <box visible={!hidden} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <CodeFrame code={code}>
          <CodeArea area={area} initial={editing.initial} path={refPath(file)} live={live} marks={{ ...marks, signs: code.signs(marks.signs) }} onChange={preview.onChange} line={line} column={column} language={settings.chosen} wrap={settings.wrap} over={cursors.paint} onCursor={moved} onMenu={menu} />
        </CodeFrame>
        <MarkNotes marks={marks} />
        <CodeStatus code={code} />
        <EditorStatus at={at} unkept={editing.dirty && unkeptOf(editing)} cursors={cursors.count} indent={settings.indent} eol={editing.eol} hasBom={opened.content.startsWith('\uFEFF')} language={settings.language} wrap={settings.wrap} vim={vim.mode} />
      </box>
    </box>
  );
}
