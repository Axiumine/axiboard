// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Image, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ZoomablePicture } from './ZoomablePicture';

/** A file's picture: pinch to zoom, drag while zoomed, double tap to zoom in where tapped and back. */
export function ImagePreview({ uri }: { uri: string }) {
  return (
    <GestureHandlerRootView style={styles.fill}>
      <ZoomablePicture>{(onShape) => <Image source={{ uri }} style={styles.fill} resizeMode="contain" onLoad={({ nativeEvent }) => onShape(nativeEvent.source)} />}</ZoomablePicture>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
