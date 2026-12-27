// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, View } from 'react-native';

import { spacing } from '@/theme';
import { Tool } from './controls';

/** The button over the grid of an Overview; where there is no grid it is in the project's menu. */
export const EditButton = ({ onPress }: { onPress: () => void }) => (
  <View style={styles.row}>
    <Tool label="Edit overview" icon="create-outline" onPress={onPress} />
  </View>
);

const styles = StyleSheet.create({ row: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: spacing.sm } });
