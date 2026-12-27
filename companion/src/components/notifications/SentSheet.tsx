// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SentFile, UserNotification } from '@axiboard/shared/notifications-model';

import { DownloadBar } from '@/components/files/DownloadBar';
import { downloadFrom, sentFile, shareFrom, useDownload, type Source } from '@/files/download';
import { byteSize } from '@/files/model';
import { useCenterDialogs } from '@/notifications/dialogs';
import { colors, spacing } from '@/theme';

import { DialogButton, DialogFrame } from './DialogFrame';

type Take = { label: string; take: (source: Source, name: string) => Promise<unknown> };

/** Android saves in a folder and shares apart; iOS does both from its share sheet, a computer from its Save dialog. */
const TAKES: Take[] =
  Platform.OS === 'android'
    ? [
        { label: 'Save', take: downloadFrom },
        { label: 'Share', take: shareFrom },
      ]
    : [{ label: Platform.OS === 'ios' ? 'Save or share' : 'Save…', take: downloadFrom }];

function FileRow({ file }: { file: SentFile }) {
  const take = (how: Take) => {
    how.take(sentFile(file.id), file.name).catch((err: any) => Alert.alert(`“${file.name}” did not arrive`, err?.message || String(err)));
  };
  return (
    <View style={styles.file}>
      <View style={styles.words}>
        <Text style={[styles.name, file.gone && styles.gone]} numberOfLines={2}>
          {file.name}
        </Text>
        <Text style={styles.size}>{file.gone ? 'No longer available' : byteSize(file.size)}</Text>
      </View>
      {file.gone ? null : TAKES.map((how) => <DialogButton key={how.label} label={how.label} accessibilityLabel={`${how.label}: ${file.name}`} onPress={() => take(how)} />)}
    </View>
  );
}

/**
 * What another device sent: its text whole, to select or copy, and its files,
 * which come from the computer when asked for. The bar of the transfer is here
 * too: the dialog covers the one under the screens.
 */
export function SentSheet({ item }: { item: UserNotification }) {
  const close = useCenterDialogs((s) => s.close);
  const downloading = useDownload((s) => !!s.current);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void Clipboard.setStringAsync(item.body).then(() => setCopied(true));
  };
  return (
    <DialogFrame
      title={item.title}
      onClose={close}
      actions={
        <>
          {item.body ? <DialogButton label={copied ? 'Copied' : 'Copy text'} onPress={copy} /> : null}
          <DialogButton main label="Close" onPress={close} />
        </>
      }
    >
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Text style={styles.size}>{new Date(item.lastAt).toLocaleString()}</Text>
        {item.body ? (
          <Text style={styles.text} selectable>
            {item.body}
          </Text>
        ) : null}
        {item.files?.map((file) => (
          <FileRow key={file.id} file={file} />
        ))}
      </ScrollView>
      {downloading ? <DownloadBar /> : null}
    </DialogFrame>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: spacing.sm },
  text: { color: colors.text, fontSize: 15, lineHeight: 22 },
  file: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  words: { flex: 1, minWidth: 0, gap: 1 },
  name: { color: colors.text, fontSize: 15 },
  gone: { color: colors.textFaint },
  size: { color: colors.textFaint, fontSize: 12 },
});
