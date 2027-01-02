// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { addFolder } from '@/sessions/folders';
import { useCapability } from '@/store/connection';
import { colors } from '@/theme';
import { FolderBrowser } from './FolderBrowser';

/**
 * "Choose a folder…" of a new session: any folder of the computer, one never used too. It is used as it is, or added to
 * the lists of sessions first, as the desktop's Add Folder does: a folder that was hidden comes back with it.
 */
export function ChooseFolder({ start, onPick }: { start: string | null; onPick: (folder: string) => void }) {
  const canAdd = useCapability('add-project');
  const [open, setOpen] = useState(false);
  const pick = (folder: string) => {
    onPick(folder);
    setOpen(false);
  };
  const add = async (folder: string) => {
    if (await addFolder(folder)) pick(folder);
  };
  return (
    <>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={styles.toggle}>{open ? 'Hide the folders' : 'Choose a folder…'}</Text>
      </Pressable>
      {open ? <FolderBrowser start={start} pickLabel="Start here" onPick={pick} other={canAdd ? { label: 'Add to the lists', onPick: add } : undefined} /> : null}
    </>
  );
}

const styles = StyleSheet.create({ toggle: { color: colors.accent, fontSize: 15 } });
