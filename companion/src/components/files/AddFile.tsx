// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the files: a new file with no name yet, and "Add a file…" of the computer's Files: any file of it, which then is in
// the list for the computer and every device, and opens.
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { FileBrowser } from '@/components/pick/FileBrowser';
import { SectionLink } from '@/components/project/Section';
import { Sheet } from '@/components/Sheet';
import { listedFileHref } from '@/files/open-listed';
import { useNewUntitled } from '@/files/open-untitled';
import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import { spacing } from '@/theme';
import type { OpenedFilesAnswer } from '@axiboard/shared/remote/dto-files';

async function addFile(file: string): Promise<void> {
  try {
    const { added, ...lists } = await act<OpenedFilesAnswer & { added: string }>('add-opened-file', [file]);
    queryClient.setQueryData(['opened-files'], lists);
    router.push(await listedFileHref(added));
  } catch (err) {
    Alert.alert('Not added', err instanceof Error ? err.message : String(err));
  }
}

export function AddFile() {
  const online = useConnection((s) => s.status.state === 'online');
  const isOffered = useCapability('add-opened-file');
  const [open, setOpen] = useState(false);
  const newUntitled = useNewUntitled();
  const pick = (file: string) => {
    setOpen(false);
    void addFile(file);
  };
  return (
    <View style={styles.link}>
      <SectionLink label="New untitled file" onPress={newUntitled} />
      {online && isOffered ? <SectionLink label="Add a file of the computer…" onPress={() => setOpen(true)} /> : null}
      <Sheet visible={open} title="Add a file of the computer" onClose={() => setOpen(false)}>
        <FileBrowser onPick={pick} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({ link: { paddingHorizontal: spacing.lg } });
