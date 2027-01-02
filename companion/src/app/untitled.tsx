// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { CodeEditor, type CodeEditorHandle } from '@/components/files/CodeEditor';
import { CursorBar } from '@/components/files/CursorBar';
import { UnsavedNotes } from '@/components/files/UnsavedNotes';
import { Sheet } from '@/components/Sheet';
import { TextPrompt } from '@/components/TextPrompt';
import type { EditorState } from '@/editor/bridge';
import { AskOnLeave } from '@/files/drafts/AskOnLeave';
import { useUnsaved, type DiskText } from '@/files/drafts/useUnsaved';
import { saveSource } from '@/files/file-source';
import { saveFolders, untitledSource, type SaveFolder } from '@/files/untitled';
import { useProjectTree } from '@/projects/queries';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

const EMPTY: DiskText = { text: '', version: undefined };
const START: EditorState = { dirty: false, canUndo: false, canRedo: false, cursors: 1 };
// iOS cannot show a dialog while the sheet before it is still sliding away.
const AFTER_SHEET_MS = Platform.OS === 'ios' ? 450 : 0;

/**
 * A new file with no name, as the desktop's New Untitled File: an editor whose text is in no file until Save, which asks for
 * a folder of a project and a name. Left without saving it asks, and the text is kept on this device as it is typed.
 */
export default function UntitledScreen() {
  const { id = 'new', projectId } = useLocalSearchParams<{ id?: string; projectId?: string }>();
  return <Untitled key={id} id={id} projectId={projectId} />;
}

function Untitled({ id, projectId }: { id: string; projectId?: string }) {
  const editor = useRef<CodeEditorHandle>(null);
  const online = useConnection((s) => s.status.state === 'online');
  const tree = useProjectTree();
  const [edit, setEdit] = useState(START);
  const [step, setStep] = useState<'folder' | SaveFolder | null>(null);
  const [isSaving, setSaving] = useState(false);
  // Who asked to save waits for the name, which can be given up at either step.
  const waiting = useRef<((isSaved: boolean) => void) | null>(null);
  const isNamed = useRef(false);
  const finish = (isSaved: boolean) => {
    setStep(null);
    isNamed.current = false;
    waiting.current?.(isSaved);
    waiting.current = null;
  };
  const save = (): Promise<boolean> => {
    if (!online) {
      Alert.alert('The computer is not connected', 'The text is kept on this device. Save it once the computer is back.');
      return Promise.resolve(false);
    }
    waiting.current?.(false);
    return new Promise((resolve) => {
      waiting.current = resolve;
      setStep('folder');
    });
  };
  const unsaved = useUnsaved({ source: untitledSource(id), name: 'this file', read: EMPTY, editor, onUnsaved: () => {}, readAgain: () => {}, save });

  const write = async ({ root }: SaveFolder, path: string) => {
    setSaving(true);
    try {
      const text = await editor.current!.getText();
      // Made now: one of that name with a text in it is not written over.
      await saveSource({ kind: 'project', root, path, isNew: true }, text);
      const isLeaving = waiting.current !== null && leaving.current;
      await unsaved.saved(text, undefined);
      finish(true);
      if (!isLeaving) router.replace({ pathname: '/file', params: { root, path } });
    } catch (err: any) {
      finish(false);
      Alert.alert('Could not save', err?.code === 'CHANGED' ? `There is already a file named ${path} there.` : err?.message || String(err));
    } finally {
      setSaving(false);
    }
  };
  // Saved on the way out: the screen that was asked for opens, not the file.
  const leaving = useRef(false);
  const leave = async () => {
    leaving.current = true;
    try {
      return await unsaved.leave();
    } finally {
      leaving.current = false;
    }
  };

  const canSave = edit.dirty && !isSaving;
  const folders = saveFolders(tree.data?.projects ?? [], projectId);
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      <Stack.Screen
        options={{
          title: 'Untitled',
          headerRight: () => (
            <Pressable onPress={() => void save()} disabled={!canSave} hitSlop={10} accessibilityRole="button" accessibilityState={{ disabled: !canSave }}>
              <Text style={[styles.save, !canSave && styles.off]}>{isSaving ? 'Saving…' : 'Save'}</Text>
            </Pressable>
          ),
        }}
      />
      <AskOnLeave isHeld={unsaved.isHeld} leave={leave} />
      <UnsavedNotes unsaved={unsaved} name="Untitled" />
      <View style={styles.screen}>
        <CodeEditor
          ref={editor}
          text={unsaved.disk?.text ?? ''}
          filename="Untitled"
          editable
          wrap
          follows
          unsaved={unsaved.unsaved}
          onChange={unsaved.onChange}
          onState={(next) => {
            setEdit(next);
            unsaved.onDirty(next.dirty);
          }}
        />
      </View>
      <CursorBar cursors={edit.cursors} onAction={(action) => editor.current?.cursors(action)} />
      <ScreenKeyboardSpacer />
      <Sheet
        visible={step === 'folder'}
        title="Save in which folder?"
        footer={folders.length ? undefined : 'There is no project to save into yet.'}
        options={folders.map((folder) => ({ label: folder.label, hint: folder.root, stay: true, onPress: () => (setStep(null), void setTimeout(() => setStep(folder), AFTER_SHEET_MS)) }))}
        onClose={() => finish(false)}
      />
      <TextPrompt
        visible={step !== null && step !== 'folder'}
        title="Name of the file"
        message="a/b.md makes the folder too."
        placeholder="notes.md"
        autoCapitalize="none"
        canSubmit={(name) => name.trim() !== '' && !name.trim().endsWith('/')}
        onClose={() => {
          setStep(null);
          // The dialog closes before it says the name.
          setTimeout(() => (isNamed.current ? undefined : finish(false)), 0);
        }}
        onSubmit={(name) => {
          isNamed.current = true;
          void write(step as SaveFolder, name.trim());
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  save: { color: colors.accent, fontSize: 17, fontWeight: '600', paddingHorizontal: spacing.sm },
  off: { opacity: 0.4 },
});
