// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { AskSelectionButton } from '@/components/agents/ask/AskSelectionButton';
import { WhoChangedButton } from '@/components/agents/quality/WhoChangedButton';
import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { CodePanels } from '@/components/files/code/CodePanels';
import { useCodeIntel } from '@/components/files/code/useCodeIntel';
import { CodeEditor, type CodeEditorHandle } from '@/components/files/CodeEditor';
import { CursorBar } from '@/components/files/CursorBar';
import { DocumentView } from '@/components/files/DocumentView';
import { EditorStatusLine, EditorToolsSheet, saveFirst, type ToolsMenu } from '@/components/files/EditorTools';
import { FileMenu, type MenuPick } from '@/components/files/FileMenu';
import { FindBar } from '@/components/files/FindBar';
import { FontSizeButtons } from '@/components/files/FontSizeButtons';
import { buttonsRoom, headerKeys, overflowing, type FileButtonKey } from '@/components/files/header-fit';
import { HtmlPreview } from '@/components/files/HtmlPreview';
import { ImagePreview } from '@/components/files/ImagePreview';
import { JsonTree } from '@/components/files/JsonTree';
import { MarkdownPreview } from '@/components/files/MarkdownPreview';
import { ProblemsLine } from '@/components/files/ProblemsLine';
import { ShareButton } from '@/components/files/ShareButton';
import { UnsavedNotes } from '@/components/files/UnsavedNotes';
import { HeaderButton } from '@/components/HeaderButton';
import type { CodeAction, EditorPlace, EditorState, FindResult } from '@/editor/bridge';
import { useEditorPrefs } from '@/editor/prefs';
import { fileCommands } from '@/palette/file-commands';
import { usePaletteHere } from '@/palette/here';
import { downloadSupported, type KnownContent } from '@/files/download';
import { AskOnLeave } from '@/files/drafts/AskOnLeave';
import { useUnsaved, type DiskText } from '@/files/drafts/useUnsaved';
import { draftPlace } from '@/files/drafts/place';
import { useLiveCode, useUsageCounts } from '@/files/live/useLiveCode';
import { useFileWatch, useMarksBase } from '@/files/useOpenFile';
import { initialRaw, rememberRaw } from '@/files/markdown-mode';
import { readSource, saveLocalCopy, saveSource, sourceKey, sourceName, sourcePlace, type FileSource } from '@/files/file-source';
import { useAreaWidth, useLayoutClass } from '@/layout/size';
import { act } from '@/projects/queries';
import { useCapability, useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';
import { DEVICE } from '@/shell/words';
import { useFileWindow } from '@/windows/PopOut';
import { lineEndsOf, type LineEnds } from '@axiboard/shared/line-ends';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

const CLEAN: EditorState = { dirty: false, canUndo: false, canRedo: false, cursors: 1 };

/** Why a file could not be shown, in words; a document past the size that travels says what to do. */
function failureText(name: string, data: { error?: string; code?: string } | undefined): string {
  if (data?.code === 'PREVIEW_UNAVAILABLE' && /\.(pdf|pptx)$/i.test(name)) return `This file is too large to show here (over 8 MB). Open it on the computer, or download it to this ${DEVICE}.`;
  return data?.error || 'Could not open the file.';
}

/**
 * A file of the computer (`source`: a project's, or one of its Files tab): text and Markdown to read or edit, images, PDFs and
 * PowerPoint presentations to look at, and any file to share. Text is shown in the code editor (CodeEditor), which
 * Edit makes editable in place; Markdown is shown formatted, or raw in the
 * editor. `inline` draws its own bar (beside the tree of the Files tab on a
 * wide screen); otherwise its buttons go in the screen's header. Of several files open at once the one in front (`isFront`)
 * is the command palette's.
 * While editing, the cursor bar sits over the keyboard (CursorBar). Find (the
 * magnifier, or Cmd/Ctrl+F on a keyboard) puts the find bar over the text,
 * with Replace while editing (FindBar).
 * Give it a `key` per file, so another file starts with no edit in progress.
 * What is typed and not saved is kept as it is typed, on the computer where its own editors find it (useUnsaved): a file
 * left with such a text opens with it, and leaving one asks.
 * A file that changes on the computer is shown as it is now, where the reader is, and marks beside the line numbers show
 * what differs from git's copy of it (useOpenFile).
 * With `line` (a search result) a text file opens scrolled to that line, which
 * is marked; a Markdown file then opens raw, where lines are lines. With
 * `section` (a link) the formatted Markdown opens at that heading.
 */
export function FileView({ source, line, section, inline = false, isFront = true }: { source: FileSource; line?: number; section?: string; inline?: boolean; isFront?: boolean }) {
  const { root, path } = sourcePlace(source);
  const online = useConnection((s) => s.status.state === 'online');
  const file = useQuery({
    queryKey: [...sourceKey(source)],
    queryFn: () => readSource(source),
    // A file of this phone opens without the computer.
    enabled: source.kind === 'local' || (online && !!root && !!path),
    // An agent or another app may have changed it since it was last open.
    refetchOnMount: 'always',
  });
  // Formatted or raw as last chosen (markdown-mode.ts); a search result's line opens raw.
  const isToWrite = source.kind === 'project' && !!source.isNew;
  const name = sourceName(source) || 'File';
  const isMarkdown = /\.(md|markdown)$/i.test(name);
  const isJson = /\.jsonc?$/i.test(name);
  const isHtml = /\.html?$/i.test(name);
  // Only Markdown opens as it reads; a page and a tree are asked for.
  const [raw, setRaw] = useState(() => isToWrite || !isMarkdown || initialRaw(line));
  // Another line of this file asked for while it is open: lines are lines in the editor only.
  const [lineShown, setLineShown] = useState(line);
  if (line !== lineShown) {
    setLineShown(line);
    if (line) setRaw(true);
  }
  const editor = useRef<CodeEditorHandle>(null);
  const [editing, setEditing] = useState(isToWrite);
  const [edit, setEdit] = useState<EditorState>(CLEAN);
  const [saving, setSaving] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [found, setFound] = useState<FindResult | null>(null);
  // On a phone the header's buttons leave the name a few letters of the navigator's own title.
  const isNarrow = useLayoutClass() === 'compact';
  const areaWidth = useAreaWidth();
  // The bar beside the tree is narrower than the window: measured once drawn.
  const [barWidth, setBarWidth] = useState(0);
  // Null until the "more" menu is asked for: it reads what its rows need only then.
  const [menu, setMenu] = useState<boolean | null>(null);
  const data = file.data;
  const isRead = data?.previewType === 'text' || data?.previewType === 'html';
  const isGone = data?.ok === false && data.code === 'ENOENT';
  const isReading = file.isFetching;
  const read = useMemo<DiskText | null>(() => (!isReading && (isRead || isGone) ? { text: data?.content ?? '', version: data?.version } : null), [isReading, isRead, isGone, data]);
  const unsaved = useUnsaved({
    source,
    name,
    read,
    isGone,
    editor,
    // Markdown is edited raw.
    onUnsaved: () => {
      setRaw(true);
      setEditing(true);
    },
    readAgain: () => void file.refetch(),
    save: () => save(),
  });
  // A file that is gone is shown when there is unsaved text of it.
  const isText = isRead || (isGone && !!unsaved.disk);
  // Changed on disk while it is open: shown as it is now, and with unsaved text the user says which stays (useUnsaved).
  useFileWatch(source, () => void file.refetch());
  const marksBase = useMarksBase(source, isRead ? (unsaved.disk?.text ?? data?.content ?? null) : null);
  const version = unsaved.disk ? unsaved.disk.version : data?.version;
  const hasPreview = isText && (isMarkdown || isJson || isHtml);
  // Find works where the text is in the editor (not the formatted Markdown, the page or the tree).
  const canFind = isText && (!hasPreview || raw);
  const closeFind = () => {
    setFindOpen(false);
    setFound(null);
  };
  // The line a broken JSON file stops at.
  const [broken, setBroken] = useState<number | null>(null);
  const previewLabel = raw ? (isMarkdown ? 'Show formatted' : isHtml ? 'Show the page' : 'Show as a tree') : isMarkdown ? 'Show raw Markdown' : 'Show the source';
  const toggleFind = () => (findOpen ? closeFind() : setFindOpen(true));
  const findButton = <HeaderButton icon="search-outline" accessibilityLabel={findOpen ? 'Close find' : 'Find in file'} onPress={toggleFind} />;
  const settings = useEditorPrefs();
  const [tools, setTools] = useState<ToolsMenu | null>(null);
  const [place, setPlace] = useState<EditorPlace | null>(null);
  const canSetEnds = useCapability('set-file-line-ends');
  const placeThere = draftPlace(source);
  /** The line ends are the file's: changed in it, and it is read again. */
  const setEnds = async (ends: LineEnds) => {
    if (edit.dirty || unsaved.conflict || !version) return saveFirst();
    try {
      await act('set-file-line-ends', [placeThere, ends, version]);
    } catch (err: any) {
      Alert.alert('Could not change the line ends', err.message);
    }
    await file.refetch();
  };
  const ends = useMemo(() => lineEndsOf(data?.content ?? ''), [data?.content]);
  // The editor shows the text: not the formatted Markdown, nor a picture.
  const inEditor = isText && (!hasPreview || raw);
  const live = useLiveCode({ source, editor, isShown: inEditor && isFront });
  const usages = useUsageCounts({ source, version: data?.version, isOn: inEditor && settings.prefs.usageHints });
  const [here, setHere] = useState('');
  const canFormat = useCapability('format-code-file') && source.kind === 'project';
  /** The text as the computer formats it, put in the editor as one edit: Save writes it. */
  const format = async (onlySelected: boolean) => {
    try {
      const { from, to, ...given } = await editor.current!.formatting();
      const { text } = await act<{ text: string }>('format-code-file', [root, path, { ...given, range: onlySelected && from < to ? { from, to } : null }]);
      if (!(await editor.current!.reformat(given.text, text))) Alert.alert('Not formatted', 'The text changed meanwhile. Try again.');
    } catch (err: any) {
      Alert.alert('Not formatted', err.message);
    }
  };
  const toolsProps = { editor, place, isEditing: editing, settings, ends, onEnds: canSetEnds && placeThere ? (ends: LineEnds) => void setEnds(ends) : null, onFormat: canFormat ? (onlySelected: boolean) => void format(onlySelected) : null, note: live.note, menu: tools, onMenu: setTools };
  const toggleRaw = () => {
    closeFind();
    if (isMarkdown) rememberRaw(!raw);
    setRaw(!raw);
  };

  // Markdown is edited raw.
  const startEditing = () => {
    setRaw(true);
    setEditing(true);
    unsaved.takeElsewhere();
  };

  const cancel = async () => {
    if (unsaved.isHeld && !(await unsaved.leave())) return;
    if (!unsaved.isHeld) unsaved.putAside();
    setEditing(false);
  };

  // A file of this phone whose original cannot be written: the text goes into the phone's copy,
  // which the share sheet can save elsewhere (Save to Files on iOS, Drive or a file manager on Android).
  const offerCopy = (why: string) => {
    Alert.alert('Save a copy?', why, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Save a copy',
        onPress: async () => {
          try {
            const text = await editor.current!.getText();
            const copy = source.kind === 'local' ? saveLocalCopy(source.uri, text) : null;
            if (!copy) throw new Error('No copy of this file was kept.');
            await Sharing.shareAsync(copy, { mimeType: 'text/markdown', UTI: 'net.daringfireball.markdown', dialogTitle: name });
            await unsaved.discard();
            setEditing(false);
          } catch (err: any) {
            Alert.alert('Could not save a copy', err?.message || String(err));
          }
        },
      },
    ]);
  };

  // Another app changed the original of a file of this phone: written over only when told to.
  const offerOverwrite = (why: string) => {
    Alert.alert('The file changed', why, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reload',
        onPress: async () => {
          await unsaved.discard();
          setEditing(false);
          await file.refetch();
        },
      },
      { text: 'Overwrite', style: 'destructive', onPress: () => void save(true) },
    ]);
  };

  /** Whether it was saved. */
  const save = async (overwrite = false): Promise<boolean> => {
    if (!editing || !editor.current) return false;
    if (unsaved.conflict) {
      Alert.alert('Choose which text stays', 'The bar over the text shows the two there are.');
      return false;
    }
    setSaving(true);
    try {
      const text = await editor.current.getText();
      const made = isGone && source.kind === 'project' ? { ...source, isNew: true } : source;
      const answer = (await saveSource(made, text, overwrite ? undefined : version)) as { version?: string } | undefined;
      const isAll = await unsaved.saved(text, answer?.version);
      await file.refetch();
      // What was typed while it was being saved is not in the file yet.
      if (isAll) setEditing(false);
      return true;
    } catch (err: any) {
      if (source.kind === 'local' && err?.code === 'READ_ONLY') offerCopy(err.message);
      else if (source.kind === 'local' && err?.code === 'CHANGED') offerOverwrite(err.message);
      // Changed on the computer: read again, it is for the user to say which text stays (UnsavedNotes).
      else if (source.kind !== 'local' && err?.code === 'CHANGED') await file.refetch();
      else Alert.alert('Could not save', err.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Text and images go as shown; any other file comes down from the computer first.
  const known: KnownContent | undefined = isText ? { text: data?.content ?? '' } : data?.previewType === 'image' && data.base64 ? { base64: data.base64 } : undefined;
  // A file of the Files tab outside the projects can only go as it is shown: the computer does not send it whole.
  const canShare = !!data && downloadSupported() && (source.kind === 'project' || !!known);
  const filePath = source.kind === 'local' || !path ? '' : source.kind === 'listed' ? source.filePath : `${root}/${path}`;

  // The buttons the name leaves room for; the others are in the "more" menu.
  const openInWindow = useFileWindow();
  const toWindow = openInWindow && source.kind !== 'local' ? () => openInWindow('file', source.kind === 'listed' ? { listed: source.filePath } : { root, path }) : null;
  const keys = headerKeys({ isEditing: editing, canFind, isText, hasPreview, hasPath: !!filePath, canShare, canPopOut: !!toWindow });
  const hidden = overflowing(keys, buttonsRoom((inline && barWidth) || areaWidth, { isInline: inline, isEditing: editing }));
  const sees = (key: FileButtonKey) => keys.includes(key) && !hidden.includes(key);
  const more = hidden.length ? <HeaderButton icon="ellipsis-horizontal" accessibilityLabel="More actions" onPress={() => setMenu(true)} /> : null;
  const pick = (choice: MenuPick) => {
    if (choice === 'find') toggleFind();
    else if (choice === 'raw') toggleRaw();
    else if (choice === 'window') toWindow?.();
    else if (choice === 'tools') setTools('tools');
    else editor.current?.[choice]();
  };

  const buttons = () => {
    if (editing) {
      const canSave = edit.dirty && !saving;
      return (
        <View style={[styles.textButtons, hidden.length > 0 && styles.tight]}>
          <Pressable onPress={cancel} disabled={saving} hitSlop={10} accessibilityRole="button">
            <Text style={styles.headerButtonDim}>Cancel</Text>
          </Pressable>
          {sees('find') ? findButton : null}
          {sees('size') ? <FontSizeButtons /> : null}
          {sees('undo') ? <HeaderButton icon="arrow-undo-outline" accessibilityLabel="Undo" onPress={() => editor.current?.undo()} disabled={!edit.canUndo || saving} /> : null}
          {sees('tools') ? <HeaderButton icon="construct-outline" accessibilityLabel="Lines, folds and language" onPress={() => setTools('tools')} /> : null}
          {sees('redo') ? <HeaderButton icon="arrow-redo-outline" accessibilityLabel="Redo" onPress={() => editor.current?.redo()} disabled={!edit.canRedo || saving} /> : null}
          {more}
          <Pressable onPress={() => save()} disabled={!canSave} hitSlop={10} accessibilityRole="button" accessibilityState={{ disabled: !canSave }}>
            <Text style={[styles.headerButton, !canSave && !saving && styles.off]}>{saving ? 'Saving…' : 'Save'}</Text>
          </Pressable>
        </View>
      );
    }
    if (!isText && !canShare) return null;
    return (
      <View style={styles.headerButtons}>
        {sees('find') ? findButton : null}
        {sees('size') ? <FontSizeButtons /> : null}
        {sees('raw') ? <HeaderButton icon={raw ? 'document-text-outline' : 'code-slash-outline'} accessibilityLabel={previewLabel} onPress={toggleRaw} /> : null}
        {sees('ask') ? <AskSelectionButton filePath={filePath} read={() => editor.current?.getSelection()} /> : null}
        {sees('who') ? <WhoChangedButton filePath={filePath} /> : null}
        {sees('share') ? <ShareButton root={root} path={path} name={name} known={known} /> : null}
        {sees('tools') ? <HeaderButton icon="construct-outline" accessibilityLabel="Lines, folds and language" onPress={() => setTools('tools')} /> : null}
        {sees('window') ? <HeaderButton icon="open-outline" accessibilityLabel="Open in a window of its own" onPress={() => toWindow?.()} /> : null}
        {more}
        {sees('edit') ? <HeaderButton icon="create-outline" accessibilityLabel={`Edit ${name}`} onPress={startEditing} /> : null}
      </View>
    );
  };

  const code = useCodeIntel({ source, editor, dirty: editing && edit.dirty, version, reload: () => void file.refetch() });
  const onEditor = (action: CodeAction) => (inEditor ? () => void code.run(action) : undefined);

  usePaletteHere(() =>
    fileCommands(
      name,
      !isFront
        ? {}
        : {
            definition: onEditor('definition'),
            usages: onEditor('usages'),
            ...(code.canRelate ? { implementations: onEditor('implementations'), type: onEditor('type'), supers: onEditor('supers') } : {}),
            problems: live.problems.length ? code.showProblems : undefined,
            format: editing && canFormat ? () => void format(false) : undefined,
            rename: onEditor('rename'),
            symbols: onEditor('symbols'),
            line: onEditor('line'),
            find: canFind ? () => setFindOpen(true) : undefined,
            edit: !editing && isText ? startEditing : undefined,
            save: editing && edit.dirty ? () => void save() : undefined,
            undo: editing && edit.canUndo ? () => editor.current?.undo() : undefined,
            redo: editing && edit.canRedo ? () => editor.current?.redo() : undefined,
          },
    ),
  );

  let body;
  // A file of this phone is not shown as last read while it is read again: an edit would start from the old text.
  if (file.isLoading || (source.kind === 'local' && !file.isFetchedAfterMount)) body = <ActivityIndicator style={{ margin: spacing.xl }} color={colors.accent} />;
  else if (!data?.ok && !isText) body = <Text style={styles.error}>{failureText(name, data)}</Text>;
  else if (data?.previewType === 'image' && data.base64) {
    body = <ImagePreview uri={`data:${data.mimeType};base64,${data.base64}`} />;
  } else if (isText && isHtml && !raw) {
    body = <HtmlPreview content={data?.content || ''} name={name} root={source.kind === 'project' ? root : null} path={path} />;
  } else if (isText && isJson && !raw) {
    body = (
      <JsonTree
        content={data?.content || ''}
        comments={/c$/i.test(name)}
        onGoTo={(at) => {
          setRaw(true);
          setBroken(at);
        }}
      />
    );
  } else if (isText && isMarkdown && !raw) {
    body = <MarkdownPreview root={root} path={path} content={data?.content || ''} section={section} />;
  } else if (isText) {
    body = (
      <View style={styles.editorBox}>
        {findOpen ? <FindBar target={editor} result={found} canReplace={editing} textLength={(data?.content ?? '').length} onClose={closeFind} /> : null}
        <UnsavedNotes unsaved={unsaved} name={name} isGone={isGone} />
        <CodeEditor
          ref={editor}
          text={unsaved.disk?.text ?? data?.content ?? ''}
          filename={name}
          editable={editing}
          line={broken ?? line}
          wrap={isMarkdown}
          follows
          marksBase={marksBase}
          prefs={settings.prefs}
          onPlace={setPlace}
          live={live.can}
          problems={live.problems}
          usages={usages}
          onLive={live.onLive}
          onProblemHere={setHere}
          onFormat={() => void (editing && canFormat ? format(false) : undefined)}
          onSave={() => void (editing && edit.dirty ? save() : undefined)}
          unsaved={unsaved.unsaved}
          onChange={unsaved.onChange}
          onState={(next) => {
            setEdit(next);
            unsaved.onDirty(next.dirty);
          }}
          onFind={setFound}
          onOpenFind={() => setFindOpen(true)}
          onCode={(action, at) => void code.run(action, at)}
        />
      </View>
    );
  } else if ((data?.previewType === 'pdf' || data?.previewType === 'pptx') && data.base64) {
    body = <DocumentView key={data.version} kind={data.previewType} base64={data.base64} name={name} />;
  } else {
    body = <Text style={styles.error}>This kind of file opens on the computer only.</Text>;
  }

  // The original is out of reach (gone, or its permission ended): the copy kept on this phone shows instead.
  if (data?.ok && data.fromCopy) {
    body = (
      <View style={styles.fill}>
        <Text style={styles.notice}>Opened from the copy kept on this {DEVICE}: the original is out of reach.</Text>
        {body}
      </View>
    );
  }
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      {inline ? (
        <View style={styles.bar} onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}>
          <View style={styles.barText}>
            <Text style={styles.barName} numberOfLines={1}>
              {name}
            </Text>
            <Text style={styles.barPath} numberOfLines={1}>
              {path}
            </Text>
          </View>
          {buttons()}
        </View>
      ) : (
        <Stack.Screen options={{ title: name, headerTitle: isNarrow ? () => <HeaderName name={name} /> : undefined, headerRight: buttons }} />
      )}
      <AskOnLeave isHeld={unsaved.isHeld} leave={unsaved.leave} />
      {body}
      {inEditor ? <ProblemsLine problems={live.problems} here={here} onPress={code.showProblems} /> : null}
      {inEditor && !isNarrow ? <EditorStatusLine {...toolsProps} /> : null}
      <EditorToolsSheet {...toolsProps} />
      {/* Over the keyboard while editing: VS Code's multiple cursors. */}
      {editing && isText ? <CursorBar cursors={edit.cursors} onAction={(action) => editor.current?.cursors(action)} /> : null}
      <ScreenKeyboardSpacer />
      <CodePanels code={code} problems={live.problems} />
      {menu === null ? null : (
        <FileMenu
          visible={menu}
          keys={hidden}
          name={name}
          root={root}
          path={path}
          filePath={filePath}
          known={known}
          read={() => editor.current?.getSelection()}
          findOpen={findOpen}
          previewLabel={previewLabel}
          canUndo={edit.canUndo && !saving}
          canRedo={edit.canRedo && !saving}
          onPick={pick}
          onClose={() => setMenu(false)}
        />
      )}
    </KeyboardAvoidingView>
  );
}

/** The file's name in a phone's header: smaller, and on two lines before it is cut. */
function HeaderName({ name }: { name: string }) {
  return (
    <Text style={styles.headerName} numberOfLines={2} accessibilityRole="header">
      {name}
    </Text>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  headerName: { color: chrome.header.text, fontSize: 14, lineHeight: 18, fontWeight: '600', paddingEnd: spacing.sm },
  notice: { color: colors.textDim, fontSize: 13, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  screen: { flex: 1, backgroundColor: colors.background },
  editorBox: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, paddingHorizontal: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.surface },
  barText: { flex: 1, minWidth: 0 },
  barName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  barPath: { color: colors.textFaint, fontSize: 12, fontFamily: mono },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  textButtons: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.sm },
  // Short of room: the words and buttons stand closer.
  tight: { gap: spacing.sm },
  headerButton: { color: colors.accent, fontSize: 17, fontWeight: '600' },
  headerButtonDim: { color: colors.textDim, fontSize: 17 },
  off: { opacity: 0.4 },
  error: { color: colors.textDim, padding: spacing.lg },
});
