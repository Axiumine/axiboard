// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Image, ScrollView, StyleSheet } from 'react-native';

/** A file's picture in Axiboard Remote: the zoom of the phone is made for fingers (ImagePreview.tsx). */
export function ImagePreview({ uri }: { uri: string }) {
  return (
    <ScrollView contentContainerStyle={styles.box}>
      <Image source={{ uri }} style={styles.image} resizeMode="contain" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', aspectRatio: 1 },
});
