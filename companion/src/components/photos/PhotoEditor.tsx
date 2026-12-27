// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Alert, BackHandler, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { useWindowInsets } from '@/layout/bottomInset';
import { call, keepEdited, parseMessage, photoScripts, usePhotoEditing, type PhotoTool } from '@/photos/editing';
import { PHOTO_HTML } from '@/photos/photo-html.generated';
import { colors, fixed, spacing } from '@/theme';

// react-native-webview types its class as WebView<P = undefined>, which makes
// every prop `never`; give it the shape it actually has.
type WebViewHandle = { injectJavaScript(script: string): void };
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

/**
 * Crop a photo and draw on it before it goes to a session: freehand, arrows,
 * circles and boxes, in a few colours; two fingers zoom. Over the whole app,
 * at its root: the camera and the photo library close as it opens, and iOS
 * shows no second modal meanwhile.
 */
export function PhotoEditor() {
  const job = usePhotoEditing((s) => s.job);
  return job ? <Editor key={job.id} job={job} /> : null;
}

const TOOLS: { tool: PhotoTool; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { tool: 'crop', label: 'Crop', icon: 'crop' },
  { tool: 'pen', label: 'Draw', icon: 'pencil' },
  { tool: 'arrow', label: 'Arrow', icon: 'arrow-forward' },
  { tool: 'circle', label: 'Circle', icon: 'ellipse-outline' },
  { tool: 'box', label: 'Box', icon: 'square-outline' },
];
const INK_NAMES = ['Red', 'Yellow', 'Green', 'Blue', 'White', 'Black'];
/** In points of the screen, whatever the photo's size. */
const SIZES = [
  { px: 3, label: 'Thin' },
  { px: 6, label: 'Medium' },
  { px: 12, label: 'Thick' },
];
const SAVE_TIMEOUT_MS = 30_000;

type State = { canUndo: boolean; canRedo: boolean; edited: boolean; cropped: boolean };
const UNTOUCHED: State = { canUndo: false, canRedo: false, edited: false, cropped: false };

function Editor({ job }: { job: NonNullable<ReturnType<typeof usePhotoEditing.getState>['job']> }) {
  const { photos, fresh, done } = job;
  const insets = useWindowInsets();
  const page = useRef<WebViewHandle>(null);
  const [index, setIndex] = useState(0);
  const [tool, setTool] = useState<PhotoTool>('pen');
  const [ink, setInk] = useState<string>(fixed.inks[0]);
  const [size, setSize] = useState(SIZES[1].px);
  const [states, setStates] = useState<Record<string, State>>({});
  const [shown, setShown] = useState<Record<string, 'shown' | 'failed'>>({});
  const [saving, setSaving] = useState(false);

  const key = String(index);
  const state = states[key] ?? UNTOUCHED;
  const edited = Object.values(states).some((s) => s.edited);
  const failed = shown[key] === 'failed';
  const drawing = tool !== 'crop';

  const run = useCallback((script: string) => page.current?.injectJavaScript(script), []);

  // --- The photos in the page: each is given once, when it is first on screen ---

  const given = useRef(new Set<string>());
  const open = useCallback(
    async (at: number) => {
      const name = String(at);
      run(call('show', name));
      if (given.current.has(name)) return;
      given.current.add(name);
      try {
        const { uri, mimeType } = photos[at];
        const base64 = await new File(uri).base64();
        for (const script of photoScripts(name, mimeType ?? 'image/jpeg', base64)) run(script);
      } catch {
        setShown((all) => ({ ...all, [name]: 'failed' }));
      }
    },
    [photos, run],
  );
  const go = (to: number) => {
    setIndex(to);
    void open(to);
  };

  const choose = (next: PhotoTool) => {
    setTool(next);
    run(call('tool', next));
  };
  const chooseInk = (next: string) => {
    setInk(next);
    run(call('color', next));
  };
  const chooseSize = (next: number) => {
    setSize(next);
    run(call('size', next));
  };

  // --- What it says ---

  // The JPEG being saved: its pieces, and who waits for it.
  const incoming = useRef<{ key: string; pieces: string[]; end: (base64: string | null) => void } | null>(null);
  const look = useRef({ index, tool, ink, size });
  useEffect(() => {
    look.current = { index, tool, ink, size };
  });

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const message = parseMessage(event.nativeEvent.data);
      if (!message) return;
      if (message.type === 'ready') {
        // The first start, or the page loaded again (the phone took its memory): it has no photo either way.
        given.current.clear();
        setStates({});
        const now = look.current;
        run(call('tool', now.tool) + call('color', now.ink) + call('size', now.size));
        void open(now.index);
      } else if (message.type === 'state') {
        const { canUndo, canRedo, edited: changed, cropped } = message;
        setStates((all) => ({ ...all, [message.key]: { canUndo, canRedo, edited: changed, cropped } }));
      } else if (message.type === 'shown') {
        setShown((all) => ({ ...all, [message.key]: 'shown' }));
      } else if (message.type === 'part') {
        if (incoming.current?.key === message.key) incoming.current.pieces.push(message.data);
      } else if (message.type === 'saved') {
        if (incoming.current?.key === message.key) incoming.current.end(incoming.current.pieces.join(''));
      } else {
        if (incoming.current?.key === message.key) incoming.current.end(null);
        else setShown((all) => ({ ...all, [message.key]: 'failed' }));
      }
    },
    [open, run],
  );

  // --- Done, or not ---

  const save = (which: string) =>
    new Promise<string>((resolve, reject) => {
      const end = (base64: string | null) => {
        clearTimeout(timer);
        incoming.current = null;
        if (base64) resolve(base64);
        else reject(new Error('The photo could not be saved. Try again, or undo the last changes.'));
      };
      const timer = setTimeout(() => end(null), SAVE_TIMEOUT_MS);
      incoming.current = { key: which, pieces: [], end };
      run(call('save', which));
    });

  const finish = async () => {
    setSaving(true);
    try {
      const out = [];
      // One at a time: each is whole in memory. One not touched goes as it is, not compressed again.
      for (const [at, photo] of photos.entries()) out.push(states[String(at)]?.edited ? await keepEdited(photo, await save(String(at))) : photo);
      done(out);
    } catch (err) {
      setSaving(false);
      Alert.alert('Not saved', (err as Error).message);
    }
  };

  const close = useCallback(() => {
    if (!edited) {
      done(null);
      return;
    }
    Alert.alert('Discard the changes?', fresh ? `What you drew is lost, and ${photos.length > 1 ? 'the photos are' : 'the photo is'} not attached.` : 'The photo stays as it was.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => done(null) },
    ]);
  }, [edited, done, fresh, photos.length]);

  useEffect(() => {
    Keyboard.dismiss();
  }, []);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => back.remove();
  }, [close]);

  const several = photos.length > 1;
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={styles.top}>
        <Tool icon="close" label={fresh ? 'Close, and attach nothing' : 'Close'} onPress={close} />
        <Tool icon="arrow-undo" label="Undo" onPress={() => run(call('undo'))} off={!state.canUndo} />
        <Tool icon="arrow-redo" label="Redo" onPress={() => run(call('redo'))} off={!state.canRedo} />
        <View style={styles.middle}>
          {several ? (
            <>
              <Tool icon="chevron-back" label="Photo before" onPress={() => go(index - 1)} off={index === 0} />
              <Text style={styles.count}>{`${index + 1} / ${photos.length}`}</Text>
              <Tool icon="chevron-forward" label="Next photo" onPress={() => go(index + 1)} off={index === photos.length - 1} />
            </>
          ) : null}
        </View>
        <Pressable onPress={finish} disabled={saving} style={({ pressed }) => [styles.done, (pressed || saving) && styles.pressed]} accessibilityRole="button" accessibilityState={{ busy: saving }}>
          {saving ? <ActivityIndicator size="small" color={fixed.white} /> : <Text style={styles.doneText}>{!fresh ? 'Done' : several ? `Add ${photos.length}` : 'Add'}</Text>}
        </Pressable>
      </View>

      <View style={styles.photo}>
        <WebView
          ref={page}
          source={{ html: PHOTO_HTML }}
          originWhitelist={['*']}
          onMessage={onMessage}
          style={styles.web}
          containerStyle={styles.web}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          nestedScrollEnabled
          automaticallyAdjustContentInsets={false}
          contentInsetAdjustmentBehavior="never"
          allowsLinkPreview={false}
          setSupportMultipleWindows={false}
          accessibilityLabel={photos[index].name}
        />
        {shown[key] === 'shown' ? null : <View style={styles.cover}>{failed ? <Text style={styles.problem}>This picture cannot be edited here. It can still be attached as it is.</Text> : <ActivityIndicator color={fixed.white} />}</View>}
      </View>

      <View style={[styles.options, drawing && styles.inks]}>
        {drawing ? (
          <>
            {fixed.inks.map((value, i) => (
              <Pressable key={value} onPress={() => chooseInk(value)} hitSlop={4} style={[styles.ink, { borderColor: value === ink ? fixed.white : 'transparent' }]} accessibilityRole="radio" accessibilityState={{ checked: value === ink }} accessibilityLabel={INK_NAMES[i]}>
                <View style={[styles.inkDot, { backgroundColor: value }]} />
              </Pressable>
            ))}
            {SIZES.map(({ px, label }) => (
              <Pressable key={px} onPress={() => chooseSize(px)} hitSlop={4} style={[styles.size, px === size && styles.on]} accessibilityRole="radio" accessibilityState={{ checked: px === size }} accessibilityLabel={label}>
                <View style={[styles.sizeDot, { width: px + 3, height: px + 3 }]} />
              </Pressable>
            ))}
          </>
        ) : (
          <>
            <Option icon="reload" label="Turn" onPress={() => run(call('turn'))} />
            <Option icon="scan-outline" label="Whole photo" onPress={() => run(call('uncrop'))} off={!state.cropped} />
          </>
        )}
      </View>

      <View style={styles.tools} accessibilityRole="tablist">
        {TOOLS.map(({ tool: each, label, icon }) => (
          <Pressable key={each} onPress={() => choose(each)} disabled={failed} style={[styles.tool, each === tool && styles.on, failed && styles.off]} accessibilityRole="tab" accessibilityState={{ selected: each === tool }} accessibilityLabel={label}>
            <Ionicons name={icon} size={22} color={each === tool ? fixed.white : fixed.viewerText} style={each === 'arrow' && styles.slanted} />
            <Text style={[styles.toolText, each === tool && styles.toolTextOn]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Tool({ icon, label, onPress, off }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; off?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={off} style={({ pressed }) => [styles.round, pressed && styles.pressed, off && styles.off]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off }}>
      <Ionicons name={icon} size={22} color={fixed.white} />
    </Pressable>
  );
}

function Option({ icon, label, onPress, off }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; off?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={off} style={({ pressed }) => [styles.option, pressed && styles.pressed, off && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: !!off }}>
      <Ionicons name={icon} size={18} color={fixed.white} />
      <Text style={styles.optionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, zIndex: 60, elevation: 60, backgroundColor: fixed.photo },
  top: { flexDirection: 'row', alignItems: 'center', height: 56, paddingHorizontal: spacing.sm },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  count: { color: fixed.white, fontSize: 14, fontWeight: '600' },
  done: { minWidth: 68, height: 38, borderRadius: 19, paddingHorizontal: spacing.lg, marginHorizontal: spacing.xs, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  doneText: { color: fixed.white, fontSize: 15, fontWeight: '700' },
  photo: { flex: 1 },
  web: { flex: 1, backgroundColor: fixed.photo },
  cover: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: fixed.photo },
  problem: { color: fixed.viewerText, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  options: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },
  // Six inks and three sizes: side by side on the narrowest phone, and not far apart on a wide one.
  inks: { justifyContent: 'space-between', gap: 0, width: '100%', maxWidth: 420, alignSelf: 'center' },
  ink: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  // Black on black, and white beside it: each has its edge.
  inkDot: { width: 21, height: 21, borderRadius: 11, borderWidth: 1, borderColor: fixed.scrimBorder },
  size: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  sizeDot: { borderRadius: 10, backgroundColor: fixed.white },
  option: { height: 38, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, borderRadius: 19, backgroundColor: fixed.photoButton },
  optionText: { color: fixed.white, fontSize: 14, fontWeight: '600' },
  tools: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  tool: { flex: 1, maxWidth: 92, height: 54, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2 },
  toolText: { color: fixed.viewerText, fontSize: 11.5 },
  toolTextOn: { color: fixed.white, fontWeight: '600' },
  slanted: { transform: [{ rotate: '-45deg' }] },
  on: { backgroundColor: fixed.photoButton },
  pressed: { opacity: 0.6 },
  off: { opacity: 0.3 },
});
