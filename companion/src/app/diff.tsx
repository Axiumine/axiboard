// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { DiffBody } from '@/components/git/DiffBody';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CodeEditor, type CodeEditorHandle } from '@/components/files/CodeEditor';
import { CursorBar } from '@/components/files/CursorBar';
import { FindBar } from '@/components/files/FindBar';
import { UnsavedNotes } from '@/components/files/UnsavedNotes';
import { LINE_STYLES, mono } from '@/components/git/diff-style';
import { useOnFront } from '@/components/git/useReadOnReturn';
import { HeaderButton } from '@/components/HeaderButton';
import { Sheet } from '@/components/Sheet';
import type { EditorState, FindResult } from '@/editor/bridge';
import { AskOnLeave } from '@/files/drafts/AskOnLeave';
import { useUnsaved, type DiskText } from '@/files/drafts/useUnsaved';
import { lineDiff } from '@/git/history';
import { diffLines, isFolderEntry } from '@/git/model';
import { readEditFile, refreshGit, saveEditFile, stageFiles, stageLines, useCanEdit, useCanStage, type EditFile } from '@/git/stage-requests';
import { vcsOf } from '@/git/vcs';
import { canEdit, editNote } from '@axiboard/shared/git-change-actions';
import { diffRows, hunkPick, lineMenu, linesLabel, NO_PICKS, pickedLines, stageVerb, toggleHunk, toggleLine, wholeFileOnlyReason, type DiffRow, type Picked, type Side } from '@/git/staging';
import { changedLineIndices, parseUnifiedDiff } from '@axiboard/shared/git-diff-model';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { PopOutButton } from '@/windows/PopOut';
import type { SideDiff } from '@axiboard/shared/remote/dto-git';

/**
 * One file's diff: a changed file against HEAD (get-project-git-diff), or a
 * file between two revisions of the Git Graph (from, to). Opened from the
 * Git tab's Staged Changes or Changes (`side`), the computer's diff of that
 * side is shown with the means to stage or unstage a hunk, picked lines, or
 * the whole file, and Edit: the file on the computer in the editor, with what
 * differs from its staged copy marked (GitFileEditor).
 */
export default function DiffScreen() {
  const {
    projectId,
    folder,
    path,
    oldPath,
    side: sideParam,
    from,
    to,
    code,
    status,
  } = useLocalSearchParams<{
    projectId: string;
    folder: string;
    path: string;
    oldPath?: string;
    side?: string;
    from?: string;
    to?: string;
    code?: string;
    status?: string;
  }>();
  const online = useConnection((s) => s.status.state === 'online');
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const canStage = useCanStage();
  const side: Side | null = !from && canStage && (sideParam === 'staged' || sideParam === 'unstaged') ? sideParam : null;
  // The list says what the file is; without that (an older list) Edit stays out.
  const change = code && status ? { path, code, status, indexStatus: code[0], worktreeStatus: code[1] } : null;
  const editable = useCanEdit() && !!side && canEdit(change);
  const [editing, setEditing] = useState(false);
  // A folder listed as one entry has no diff to ask for; its row in the list stages it.
  const folderEntry = isFolderEntry(path);
  const result = useQuery({
    queryKey: ['diff', projectId, folder, path, from, to, side],
    queryFn: () =>
      from
        ? // The Git Graph sends both versions; the diff is worked out here.
          request<{ oldContent?: string; newContent?: string; error?: string }>('get-git-graph-file-diff-between', [projectId, folder, from, to || null, path])
        : request<SideDiff>('get-project-git-diff', [projectId, folder, path, ...(side ? [side] : [])]),
    enabled: online && !!projectId && !!folder && !!path && !folderEntry,
    refetchOnMount: 'always',
  });
  // The file may have changed while the app was away; the picked lines stay while it has not.
  useOnFront(() => {
    void queryClient.invalidateQueries({ queryKey: ['diff', projectId, folder, path, from, to, side] }, { cancelRefetch: false });
  });
  const lines = useMemo(() => {
    const data: any = result.data;
    if (!data || data.error || side) return [];
    return from ? lineDiff(data.oldContent || '', data.newContent || '') : diffLines(data.diff || '');
  }, [result.data, from, side]);
  const empty = !result.isLoading && !result.data?.error && !lines.length;

  if (folderEntry) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: path, headerRight: undefined }} />
        <Text style={styles.empty}>A folder, listed as one entry: there is no diff of it.</Text>
      </View>
    );
  }

  if (editing && change) {
    return (
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
        <GitFileEditor
          projectId={projectId}
          folder={folder}
          path={path}
          note={editNote(change, vcsOf(projectId))}
          onExit={() => {
            setEditing(false);
            refreshGit(queryClient, projectId).catch(() => {});
          }}
        />
      </KeyboardAvoidingView>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: (path || '').split('/').pop() || 'Diff', headerRight: () => <PopOutButton kind="diff" params={{ projectId, folder, path, oldPath, side: sideParam, from, to, code, status }} /> }} />
      {result.isLoading ? <ActivityIndicator style={{ margin: spacing.xl }} color={colors.accent} /> : null}
      {result.data?.error ? <Text style={styles.empty}>{result.data.error}</Text> : null}
      {side && !result.isLoading && !result.data?.error ? (
        <StagingDiff projectId={projectId} folder={folder} path={path} oldPath={oldPath} side={side} data={result.data as SideDiff} onEdit={editable ? () => setEditing(true) : undefined} />
      ) : (
        <>
          {empty ? <Text style={styles.empty}>No differences.</Text> : null}
          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom }}>
            <DiffBody lines={lines} style={styles.line} contentStyle={styles.content} />
          </ScrollView>
        </>
      )}
    </View>
  );
}

/** The diff of one side, by hunk and line, with the buttons that stage it, and Edit with `onEdit`. */
function StagingDiff({ projectId, folder, path, oldPath, side, data, onEdit }: { projectId: string; folder: string; path: string; oldPath?: string; side: Side; data: SideDiff; onEdit?: () => void }) {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const diff = data?.diff ?? '';
  const diffId = data?.diffId ?? '';
  const parsed = useMemo(() => parseUnifiedDiff(diff), [diff]);
  const rows = useMemo(() => diffRows(parsed), [parsed]);
  // Mercurial chooses whole files for a commit: its lines are not picked.
  const reason = vcsOf(projectId) === 'hg' ? 'With Mercurial a commit takes whole files, not single lines.' : wholeFileOnlyReason(parsed, !!data?.truncated);
  const canPick = !reason && !!diffId;
  const [busy, setBusy] = useState(false);
  // The changed line a long press opened the sheet of: its index in the diff, its hunk and its text.
  const [menu, setMenu] = useState<{ index: number; hunk: number; text: string } | null>(null);
  // The picks are lines of one diff: another diff (the file changed) starts with none.
  const [picks, setPicks] = useState<{ diffId: string; set: Picked }>({ diffId: '', set: NO_PICKS });
  const picked = picks.diffId === diffId ? picks.set : NO_PICKS;
  const setPicked = (set: Picked) => setPicks({ diffId, set });
  const verb = stageVerb(side);
  const count = pickedLines(parsed, picked).length;

  /** Read the changes and the diff again, whatever happened. */
  const refresh = () => refreshGit(queryClient, projectId);

  const applyLines = async (lines: number[]) => {
    if (!lines.length || busy) return;
    setBusy(true);
    try {
      const outcome = await stageLines(projectId, folder, path, side, diffId, lines);
      setPicks({ diffId: '', set: NO_PICKS });
      if (!outcome.ok) {
        if (outcome.stale) Alert.alert('The file changed', `It changed after this diff was read, so nothing was ${verb === 'Stage' ? 'staged' : 'unstaged'}. The diff is read again: pick the lines once more.`);
        else Alert.alert(`Could not ${verb.toLowerCase()}`, outcome.error);
      }
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const applyFile = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // Unstaging a renamed file names the old path too, or the deletion would stay staged.
      await stageFiles(projectId, folder, side === 'staged' && oldPath ? [path, oldPath] : [path], side === 'unstaged');
      setPicks({ diffId: '', set: NO_PICKS });
    } catch (err: any) {
      Alert.alert(`Could not ${verb.toLowerCase()}`, err?.message || String(err));
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const renderRow = (row: DiffRow) => {
    if (row.kind === 'meta')
      return (
        <Text key={row.key} style={[styles.line, styles.meta]}>
          {row.text || ' '}
        </Text>
      );
    if (row.kind === 'hunk') {
      const state = hunkPick(parsed, row.hunk, picked);
      return (
        <View key={row.key} style={styles.hunk}>
          <Text style={styles.hunkText} numberOfLines={1}>
            {row.text}
          </Text>
          {canPick ? (
            <View style={styles.hunkButtons}>
              <SmallButton
                label={state === 'all' ? 'Unselect' : 'Select'}
                icon={state === 'all' ? 'checkmark-circle' : state === 'some' ? 'remove-circle-outline' : 'ellipse-outline'}
                onPress={() => setPicked(toggleHunk(parsed, row.hunk, picked))}
                accessibilityLabel={`${state === 'all' ? 'Unselect' : 'Select'} the lines of this hunk`}
              />
              <SmallButton label={`${verb} Hunk`} icon={side === 'unstaged' ? 'add' : 'remove'} primary disabled={busy} onPress={() => applyLines(changedLineIndices(parsed, row.hunk))} accessibilityLabel={`${verb} this hunk`} />
            </View>
          ) : null}
        </View>
      );
    }
    const changed = row.lineKind === 'add' || row.lineKind === 'remove';
    const on = changed && picked.has(row.index);
    const style = row.lineKind === 'add' ? LINE_STYLES.add : row.lineKind === 'remove' ? LINE_STYLES.del : row.lineKind === 'eof' ? LINE_STYLES.meta : LINE_STYLES.context;
    const content = (
      <>
        <View style={styles.gutter}>{canPick && changed ? <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={15} color={on ? colors.accent : colors.textFaint} /> : null}</View>
        <Text style={[styles.lineText, style]}>{row.text || ' '}</Text>
      </>
    );
    return canPick && changed ? (
      <Pressable
        key={row.key}
        onPress={() => setPicked(toggleLine(picked, row.index))}
        onLongPress={() => setMenu({ index: row.index, hunk: row.hunk, text: row.text })}
        accessibilityHint="Long press to stage the selection or the hunk"
        style={[styles.lineRow, style, on && styles.picked]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={row.text}
      >
        {content}
      </Pressable>
    ) : (
      <View key={row.key} style={[styles.lineRow, style]}>
        {content}
      </View>
    );
  };

  if (!rows.length) {
    return (
      <>
        <Text style={styles.empty}>{side === 'staged' ? 'Nothing is staged in this file.' : 'Nothing left to stage in this file.'}</Text>
        {onEdit ? (
          <View style={[styles.bar, styles.barEnd, { paddingBottom: insets.bottom + spacing.md }]}>
            <BarButton label="Edit" onPress={onEdit} />
          </View>
        ) : null}
      </>
    );
  }

  return (
    <>
      <ScrollView style={styles.body}>
        <ScrollView horizontal contentContainerStyle={styles.content}>
          <View>{rows.map(renderRow)}</View>
        </ScrollView>
      </ScrollView>
      <Sheet
        visible={!!menu}
        title={menu?.text.trim().slice(0, 100)}
        options={
          menu
            ? lineMenu(parsed, picked, menu.index, menu.hunk, side).map((entry) => ({
                label: entry.label,
                hint: 'hint' in entry ? entry.hint : undefined,
                onPress: () => (entry.key === 'clear' ? setPicked(NO_PICKS) : applyLines(entry.lines)),
              }))
            : []
        }
        onClose={() => setMenu(null)}
      />
      <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.md }]}>
        {reason ? <Text style={styles.reason}>{reason}</Text> : null}
        <View style={styles.barButtons}>
          {count > 0 ? (
            <>
              <BarButton label={linesLabel(side, count)} primary disabled={busy} onPress={() => applyLines(pickedLines(parsed, picked))} />
              <BarButton label="Clear" disabled={busy} onPress={() => setPicked(NO_PICKS)} />
            </>
          ) : null}
          {onEdit ? <BarButton label="Edit" disabled={busy} onPress={onEdit} /> : null}
          <BarButton label={`${verb} file`} disabled={busy} onPress={applyFile} />
          {busy ? <ActivityIndicator size="small" color={colors.accent} /> : null}
        </View>
      </View>
    </>
  );
}

const CLEAN: EditorState = { dirty: false, canUndo: false, canRedo: false, cursors: 1 };

/**
 * Edit mode: the file as it is on the computer, editable, with what differs
 * from its staged copy marked as it is typed (`note` says what it is compared
 * with). Save writes it and stays here; the edit becomes a change to stage.
 * Exit Edit Mode goes back to the diff, after asking about what is not saved,
 * which is kept meanwhile as in every editor (useUnsaved). Of a file changed on
 * the computer since it was opened the user says which text stays.
 */
function GitFileEditor({ projectId, folder, path, note, onExit }: { projectId: string; folder: string; path: string; note: string; onExit: () => void }) {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const editor = useRef<CodeEditorHandle>(null);
  const [file, setFile] = useState<EditFile | null>(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<EditorState>(CLEAN);
  const [saving, setSaving] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [found, setFound] = useState<FindResult | null>(null);
  const name = path.split('/').pop() || path;
  const closeFind = () => {
    setFindOpen(false);
    setFound(null);
  };

  const [times, setTimes] = useState(0);
  const readAgain = () => setTimes((n) => n + 1);
  // Read when it opens, and again when the computer says that it changed: what is typed here stays (useUnsaved).
  useEffect(() => {
    let cancelled = false;
    readEditFile(projectId, folder, path)
      .then((read) => {
        if (!cancelled) setFile(read);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, folder, path, times]);

  const read = useMemo<DiskText | null>(() => file && { text: file.content, version: file.version }, [file]);
  const unsaved = useUnsaved({ source: { kind: 'project', root: folder, path }, name, read, editor, onUnsaved: () => {}, readAgain, save: () => save() });

  /** Whether it was saved. */
  const save = async (): Promise<boolean> => {
    if (!editor.current || saving) return false;
    if (unsaved.conflict) {
      Alert.alert('Choose which text stays', 'The bar over the text shows the two there are.');
      return false;
    }
    setSaving(true);
    try {
      const text = await editor.current.getText();
      const outcome = await saveEditFile(projectId, folder, path, text, unsaved.disk?.version ?? null);
      if (outcome.ok) {
        await unsaved.saved(text, outcome.version);
        // The lists, with the edit to stage.
        await refreshGit(queryClient, projectId);
        return true;
      }
      // Changed after the edit began, perhaps by an agent: the two texts are shown, and the user says which stays.
      if (outcome.changed) readAgain();
      else Alert.alert('Could not save', outcome.error);
    } catch (err: any) {
      Alert.alert('Could not save', err?.message || String(err));
    } finally {
      setSaving(false);
    }
    return false;
  };

  return (
    <>
      <AskOnLeave isHeld={unsaved.isHeld} leave={unsaved.leave} />
      <Stack.Screen
        options={{
          title: name,
          headerRight: () => (
            <View style={styles.headerButtons}>
              <HeaderButton icon="search-outline" accessibilityLabel={findOpen ? 'Close find' : 'Find in file'} onPress={() => (findOpen ? closeFind() : setFindOpen(true))} disabled={!file} />
              <HeaderButton icon="arrow-undo-outline" accessibilityLabel="Undo" onPress={() => editor.current?.undo()} disabled={!edit.canUndo || saving} />
              <HeaderButton icon="arrow-redo-outline" accessibilityLabel="Redo" onPress={() => editor.current?.redo()} disabled={!edit.canRedo || saving} />
            </View>
          ),
        }}
      />
      {error ? <Text style={styles.empty}>{error}</Text> : null}
      {!file && !error ? <ActivityIndicator style={{ margin: spacing.xl }} color={colors.accent} /> : null}
      {file ? (
        <>
          <Text style={styles.editNote}>{note}</Text>
          {findOpen ? <FindBar target={editor} result={found} canReplace textLength={file.content.length} onClose={closeFind} /> : null}
          <UnsavedNotes unsaved={unsaved} name={name} />
          <CodeEditor
            ref={editor}
            text={unsaved.disk?.text ?? file.content}
            base={file.base}
            filename={name}
            editable
            follows
            unsaved={unsaved.unsaved}
            onChange={unsaved.onChange}
            onState={(next) => {
              setEdit(next);
              unsaved.onDirty(next.dirty);
            }}
            onFind={setFound}
            onOpenFind={() => setFindOpen(true)}
          />
          <CursorBar cursors={edit.cursors} onAction={(action) => editor.current?.cursors(action)} />
        </>
      ) : (
        <View style={styles.body} />
      )}
      <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.md }]}>
        <View style={[styles.barButtons, styles.barEnd]}>
          {saving ? <ActivityIndicator size="small" color={colors.accent} /> : null}
          <BarButton label="Exit Edit Mode" disabled={saving} onPress={() => void unsaved.leave().then((isLeft) => (isLeft ? onExit() : undefined))} />
          {file ? (
            <BarButton
              label={saving ? 'Saving…' : 'Save'}
              primary
              disabled={!edit.dirty || saving}
              onPress={() => {
                save().catch(() => {});
              }}
            />
          ) : null}
        </View>
      </View>
    </>
  );
}

function SmallButton({ label, icon, primary, disabled, onPress, accessibilityLabel }: { label: string; icon: keyof typeof Ionicons.glyphMap; primary?: boolean; disabled?: boolean; onPress: () => void; accessibilityLabel: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={4} style={({ pressed }) => [styles.small, primary && styles.smallPrimary, disabled && styles.disabled, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Ionicons name={icon} size={14} color={primary ? colors.accent : colors.textDim} />
      <Text style={[styles.smallText, primary && styles.smallTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

function BarButton({ label, primary, disabled, onPress }: { label: string; primary?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.barButton, primary && styles.barPrimary, disabled && styles.disabled, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={[styles.barText, primary && styles.barTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1 },
  content: { paddingVertical: spacing.md },
  line: { fontFamily: mono, fontSize: 12, lineHeight: 17, paddingHorizontal: spacing.md },
  meta: { color: colors.textFaint },
  empty: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
  hunk: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: 4, gap: 6, marginTop: spacing.sm, backgroundColor: 'rgba(128,136,255,0.07)' },
  hunkText: { fontFamily: mono, fontSize: 12, lineHeight: 17, color: colors.accent },
  hunkButtons: { flexDirection: 'row', gap: spacing.sm },
  lineRow: { flexDirection: 'row', alignItems: 'center' },
  gutter: { width: 28, alignItems: 'center', justifyContent: 'center' },
  lineText: { fontFamily: mono, fontSize: 12, lineHeight: 19, paddingRight: spacing.md },
  picked: { backgroundColor: 'rgba(128,136,255,0.28)' },
  small: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: spacing.md, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)' },
  smallPrimary: { backgroundColor: 'rgba(128,136,255,0.16)' },
  smallText: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  smallTextPrimary: { color: colors.accent },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.6 },
  bar: { gap: spacing.sm, padding: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface },
  reason: { color: colors.textFaint, fontSize: 12 },
  barButtons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  barButton: { minHeight: 40, paddingHorizontal: spacing.lg, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  barPrimary: { backgroundColor: 'rgba(128,136,255,0.22)' },
  barText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  barTextPrimary: { color: '#e4e4fa' },
  barEnd: { justifyContent: 'flex-end' },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  editNote: { color: colors.textFaint, fontSize: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
