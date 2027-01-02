// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { create } from 'zustand';

import { ZoomablePicture } from '@/components/files/ZoomablePicture';
import { useWindowInsets } from '@/layout/bottomInset';
import type { ChatImage } from '@axiboard/shared/chat/transcript';
import { fixed, spacing } from '@/theme';

/** What the whole picture leaves around it, for the buttons above and the caption below. */
const MARGIN = { x: spacing.md, y: 96 };

// One viewer for the whole chat; any image opens it with its neighbours.
const useViewer = create<{ images: ChatImage[]; index: number }>(() => ({ images: [], index: 0 }));

/** Show `images` full screen, starting at `index`. */
export function openImages(images: ChatImage[], index = 0) {
  useViewer.setState({ images, index });
}

const close = () => useViewer.setState({ images: [], index: 0 });

/** Save the image in the cache, where the share sheet can read it, and open the sheet. */
async function shareImage(image: ChatImage) {
  try {
    const ext = (image.mediaType.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '');
    const file = new File(Paths.cache, `image-${Date.now()}.${ext}`);
    await file.write(image.uri.slice(image.uri.indexOf(',') + 1), { encoding: 'base64' });
    await Sharing.shareAsync(file.uri, { mimeType: image.mediaType, dialogTitle: 'Share image' });
  } catch (err: any) {
    Alert.alert('Could not share the image', err?.message || String(err));
  }
}

/**
 * The full-screen image viewer of the chat: close and share at the top, the image, and a way between several. A zoomed
 * picture stays between the system's bars, so its edges can be dragged into sight and the clock stays on black; what
 * is over the picture has a dark ground of its own, as the picture may be white.
 */
export function ImageViewer() {
  const { images, index } = useViewer();
  const insets = useWindowInsets();
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    Sharing.isAvailableAsync().then(setCanShare, () => setCanShare(false));
  }, []);
  const image = images[index];
  const step = (by: number) => useViewer.setState({ index: Math.min(Math.max(index + by, 0), images.length - 1) });
  const bars = { top: insets.top, bottom: insets.bottom, left: insets.left, right: insets.right };
  // The whole picture leaves the buttons at least the room it did with the box as large as the window.
  const margin = { x: MARGIN.x, y: MARGIN.y - Math.min(insets.top, insets.bottom) };

  return (
    <Modal visible={!!image} transparent animationType="fade" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={styles.screen}>
        {/* The viewer is black in every theme. */}
        {image ? <StatusBar style="light" /> : null}
        {image ? (
          <View style={[styles.stage, bars]}>
            {/* A new image starts unzoomed. Not draggable: a browser's drag of an image would take the mouse's. */}
            <ZoomablePicture key={index} margin={margin}>
              {(onShape) => <Image source={{ uri: image.uri }} style={styles.image} contentFit="contain" cachePolicy="memory" draggable={false} accessibilityIgnoresInvertColors onLoad={({ source }) => onShape(source)} />}
            </ZoomablePicture>
          </View>
        ) : null}
        <View style={[styles.top, { paddingTop: insets.top + spacing.xs }]}>
          <Pressable onPress={close} style={[styles.button, styles.ground]} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={26} color={fixed.white} />
          </Pressable>
          {images.length > 1 ? (
            <Text style={[styles.count, styles.ground, styles.words]}>
              {index + 1} / {images.length}
            </Text>
          ) : null}
          {canShare && image ? (
            <Pressable onPress={() => shareImage(image)} style={[styles.button, styles.ground]} accessibilityRole="button" accessibilityLabel="Share image">
              <Ionicons name="share-outline" size={23} color={fixed.white} />
            </Pressable>
          ) : (
            <View style={styles.button} />
          )}
        </View>
        <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing.sm }]}>
          {images.length > 1 ? (
            <Pressable onPress={() => step(-1)} disabled={index === 0} style={[styles.button, styles.ground, index === 0 && styles.off]} accessibilityRole="button" accessibilityLabel="Previous image">
              <Ionicons name="chevron-back" size={24} color={fixed.white} />
            </Pressable>
          ) : null}
          <Text style={[styles.caption, styles.ground, styles.words]}>Pinch or double-tap to zoom</Text>
          {images.length > 1 ? (
            <Pressable onPress={() => step(1)} disabled={index === images.length - 1} style={[styles.button, styles.ground, index === images.length - 1 && styles.off]} accessibilityRole="button" accessibilityLabel="Next image">
              <Ionicons name="chevron-forward" size={24} color={fixed.white} />
            </Pressable>
          ) : null}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: fixed.viewer },
  stage: { ...StyleSheet.absoluteFill },
  image: { flex: 1 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.sm },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.sm },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  ground: { backgroundColor: fixed.scrim, borderRadius: 22 },
  words: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, overflow: 'hidden' },
  off: { opacity: 0.3 },
  count: { color: fixed.viewerText, fontSize: 13 },
  caption: { color: fixed.viewerTextDim, fontSize: 13, textAlign: 'center' },
});
