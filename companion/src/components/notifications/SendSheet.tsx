// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { pickTarget, targetNote, type SendTarget, type SendTo } from '@axiboard/shared/send-model';

import { ErrorText, Field, Hint, Label } from '@/components/form';
import { byteSize } from '@/files/model';
import { pickUploads, type UploadItem, type UploadSource } from '@/files/upload';
import { useCenterDialogs } from '@/notifications/dialogs';
import { draftProblem, sendDraft } from '@/notifications/send';
import { attachmentName } from '@/sessions/attachments';
import { FileDrop } from '@/shell/FileDrop';
import { ON_COMPUTER } from '@/shell/words';
import { request } from '@/store/connection';
import { colors, spacing } from '@/theme';

import { DialogButton, DialogFrame } from './DialogFrame';

/** Where files come from: a computer has no photo library, and takes them dropped or pasted too. */
const SOURCES: { source: UploadSource; label: string; icon: 'document-outline' | 'images-outline' }[] = ON_COMPUTER
  ? [{ source: 'files', label: 'Choose files…', icon: 'document-outline' }]
  : [{ source: 'files', label: 'Files', icon: 'document-outline' }, { source: 'photos', label: 'Photos and videos', icon: 'images-outline' }];

function Files({ files }: { files: UploadItem[] }) {
  const { addFiles, change } = useCenterDialogs.getState();
  const pick = (source: UploadSource) => {
    pickUploads(source, { videos: true }).then(addFiles).catch((err: any) => Alert.alert('Nothing was added', err?.message || String(err)));
  };
  return (
    <View style={styles.files}>
      <View style={[styles.sources, ON_COMPUTER && styles.drop]}>
        {ON_COMPUTER ? <Text style={styles.dropText}>Drop files here, or</Text> : null}
        {SOURCES.map(({ source, label, icon }) => (
          <Pressable key={source} onPress={() => pick(source)} style={({ pressed }) => [styles.source, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Add: ${label}`}>
            <Ionicons name={icon} size={17} color={colors.accent} />
            <Text style={styles.sourceText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {files.map((file) => (
        <View key={file.uri} style={styles.file}>
          <Text style={styles.fileName} numberOfLines={1}>{file.name}</Text>
          {file.size === undefined ? null : <Text style={styles.fileSize}>{byteSize(file.size)}</Text>}
          <Pressable onPress={() => change({ files: files.filter((one) => one !== file) })} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`}>
            <Ionicons name="close" size={17} color={colors.textDim} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

function Tick({ label, note, on, disabled, onPress }: { label: string; note?: string; on: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.target, disabled && styles.off]} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !!disabled }} accessibilityLabel={[label, note].filter(Boolean).join(', ')}>
      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? colors.accent : colors.textDim} />
      <Text style={styles.targetName} numberOfLines={1}>{label}</Text>
      {note ? <Text style={styles.targetNote}>{note}</Text> : null}
    </Pressable>
  );
}

function Targets({ to }: { to: SendTo }) {
  const { change } = useCenterDialogs.getState();
  const targets = useQuery({ queryKey: ['send-targets'], queryFn: (): Promise<SendTarget[]> => request('get-send-targets') });
  if (targets.isError) return <ErrorText>{(targets.error as Error).message}</ErrorText>;
  return (
    <View>
      <Label>To</Label>
      <Tick label="All devices" on={to === 'all'} onPress={() => change({ to: to === 'all' ? [] : 'all' })} />
      {targets.data?.map((target) => (
        <Tick
          key={target.id}
          label={target.name}
          note={targetNote(target)}
          on={to !== 'all' && to.includes(target.id)}
          disabled={!target.ready}
          onPress={() => change({ to: pickTarget(to, target.id) })}
        />
      ))}
    </View>
  );
}

/**
 * Send: a text, files and who gets them. The dialog goes as soon as it is sent,
 * and the bar every transfer has shows the files on their way; it comes back as
 * it was when they did not arrive (notifications/send.ts).
 */
export function SendSheet({ problem: before }: { problem?: string }) {
  const draft = useCenterDialogs((s) => s.draft);
  const { change, addFiles, close, clear } = useCenterDialogs.getState();
  const [problem, setProblem] = useState(before ?? '');
  const cancel = () => {
    close();
    clear();
  };
  const send = () => {
    const why = draftProblem(draft);
    setProblem(why);
    if (!why) void sendDraft();
  };
  return (
    <DialogFrame title="Send" onClose={cancel} actions={<><DialogButton label="Cancel" onPress={cancel} /><DialogButton main label="Send" onPress={send} /></>}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field
          multiline
          autoFocus={ON_COMPUTER}
          autoCapitalize="sentences"
          autoCorrect
          spellCheck
          placeholder="Write something…"
          accessibilityLabel="Text"
          value={draft.text}
          onChangeText={(text) => change({ text })}
          style={styles.text}
        />
        <Files files={draft.files} />
        <Targets to={draft.to} />
        {ON_COMPUTER ? null : <Hint>Who is offline gets it when they connect.</Hint>}
      </ScrollView>
      <ErrorText>{problem}</ErrorText>
      <FileDrop label="Add to what you send" paste onFiles={(files) => addFiles(files.map(({ uri, name, size }) => ({ uri, name: attachmentName(name), size })))} />
    </DialogFrame>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: spacing.md },
  text: { minHeight: 88, maxHeight: 220 },
  files: { gap: spacing.xs },
  sources: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  drop: { justifyContent: 'center', padding: spacing.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 8 },
  dropText: { color: colors.textDim, fontSize: 14 },
  source: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: ON_COMPUTER ? 32 : 40, paddingHorizontal: spacing.md, borderRadius: 8, backgroundColor: 'rgba(128,136,255,0.14)' },
  sourceText: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  file: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
  fileName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 14 },
  fileSize: { color: colors.textFaint, fontSize: 12 },
  target: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: ON_COMPUTER ? 30 : 44 },
  targetName: { flexShrink: 1, color: colors.text, fontSize: 15 },
  targetNote: { marginLeft: 'auto', color: colors.textFaint, fontSize: 12 },
  off: { opacity: 0.5 },
  pressed: { opacity: 0.6 },
});
