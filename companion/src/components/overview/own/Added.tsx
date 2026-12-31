// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { attachmentName } from '@/sessions/attachments';
import { addFiles, pickAndAdd, useAdding } from '@/overview/added-files';
import { FileDrop } from '@/shell/FileDrop';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { addingText, COPIED_TEXT, dropText } from '@axiboard/shared/overview/added-files';
import { softSource } from '@axiboard/shared/overview/view-state';
import { added, addedRows } from '@axiboard/shared/overview/widgets/files';
import { Rows } from '../bodies/Rows';
import { BOX_PADDING, BUTTON_AREA, isSecondPress } from '../bodies/parts';
import { CardText } from '../CardText';
import type { OwnProps } from './index';

// The files added to the project: a button for more of them, which opens the system's picker, and the latest ones. On a
// computer they can be dropped on it too.

const canDrop = Platform.OS === 'web';

export function Added({ project, sources, now, room, width, scale: { fit, button }, onAction }: OwnProps) {
  const adding = useAdding((state) => state.byProject[project.id] ?? 0);
  const canAdd = useCapability('upload-project-file-chunk');
  const source = softSource({ sources, now }, 'added');
  const total = source?.total ?? 0;
  const left = room - BUTTON_AREA;
  const press = () => {
    if (!isSecondPress() && !adding) void pickAndAdd(project);
  };
  const said = canDrop && canAdd ? dropText(total) : COPIED_TEXT;
  return (
    <View style={styles.all}>
      <View style={styles.place}>
        {canAdd ? (
          <Pressable onPress={press} style={({ pressed }) => [styles.area, (pressed || adding > 0) && styles.faded]} accessibilityRole="button" accessibilityLabel="Add files" aria-disabled={adding > 0} aria-busy={adding > 0}>
            <View style={[styles.box, { height: button }]}>
              <CardText style={styles.text} numberOfLines={1}>
                Add files
              </CardText>
            </View>
          </Pressable>
        ) : null}
        <CardText style={styles.said} numberOfLines={1} aria-live="polite">
          {adding ? addingText(adding) : said}
        </CardText>
      </View>
      {source && total > 0 && left >= fit.heights.row ? <Rows body={{ kind: 'rows', rows: addedRows(source, now) }} height={left} width={width} title={added.title} total={total} isLeast={false} opens={{ op: 'open-tab', tab: 'files' }} onAction={onAction} /> : null}
      {canAdd ? (
        <FileDrop
          label={dropText(total)}
          onFiles={(files) => {
            void addFiles(
              project,
              files.map(({ uri, name }) => ({ uri, name: attachmentName(name) })),
            );
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { flexGrow: 1 },
  place: { height: BUTTON_AREA, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  area: { height: BUTTON_AREA, justifyContent: 'center' },
  box: { justifyContent: 'center', paddingHorizontal: BOX_PADDING, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(255,255,255,0.05)' },
  faded: { opacity: 0.6 },
  text: { color: colors.text, fontSize: 15, fontWeight: '600' },
  said: { flex: 1, color: colors.textDim, fontSize: 13 },
});
